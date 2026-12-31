from __future__ import annotations
import json
from pathlib import Path
from typing import Literal
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, model_validator

app = FastAPI(title="Structura AI Analysis API", version="0.8.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=False, allow_methods=["*"], allow_headers=["*"])

class Node(BaseModel):
    id: int
    x: float
    y: float

class Member(BaseModel):
    id: int
    i: int
    j: int
    kind: Literal["column", "beam"]

class Load(BaseModel):
    node: int
    fx: float = 0.0
    fy: float = 0.0
    mz: float = 0.0

class MemberLoad(BaseModel):
    member: int
    qx: float = 0.0
    qy: float = 0.0

class Restraint(BaseModel):
    node: int
    ux: bool = False
    uy: bool = False
    rz: bool = False

class ModelData(BaseModel):
    nodes: list[Node]
    members: list[Member]
    supports: list[int] = Field(default_factory=list)
    restraints: list[Restraint] = Field(default_factory=list)
    loads: list[Load]
    member_loads: list[MemberLoad] = Field(default_factory=list)

class Properties(BaseModel):
    E: float = Field(gt=0, description="Elastic modulus in consistent force/length units")
    A_column: float = Field(gt=0)
    I_column: float = Field(gt=0)
    A_beam: float = Field(gt=0)
    I_beam: float = Field(gt=0)

class MemberProperties(BaseModel):
    member_id: int
    material_name: str = Field(min_length=1, max_length=80)
    E_Pa: float = Field(gt=0)
    A_m2: float = Field(gt=0)
    I_m4: float = Field(gt=0)
    section_name: str = Field(default="مقطع سفارشی", min_length=1, max_length=80)


class SolveRequest(BaseModel):
    model: ModelData
    properties: Properties
    member_properties: list[MemberProperties] = Field(default_factory=list)

class Material(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    kind: Literal["steel", "concrete"]
    E_MPa: float = Field(gt=0, description="Elastic modulus in MPa")
    density_kg_m3: float = Field(gt=0, le=30000)
    poisson: float = Field(gt=0, lt=0.5)
    fy_MPa: float | None = Field(default=None, gt=0)
    fu_MPa: float | None = Field(default=None, gt=0)
    fc_MPa: float | None = Field(default=None, gt=0)
    alpha_per_C: float | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def validate_material_properties(self):
        if self.kind == "steel":
            if self.fy_MPa is None or self.fu_MPa is None:
                raise ValueError("Steel requires both fy_MPa and fu_MPa")
            if self.fu_MPa < self.fy_MPa:
                raise ValueError("Steel fu_MPa must be greater than or equal to fy_MPa")
            if self.fc_MPa is not None:
                raise ValueError("fc_MPa is only applicable to concrete")
        if self.kind == "concrete":
            if self.fc_MPa is None:
                raise ValueError("Concrete requires fc_MPa")
            if self.fy_MPa is not None or self.fu_MPa is not None:
                raise ValueError("fy_MPa and fu_MPa are not used for concrete in this model")
        return self


class SectionRequest(BaseModel):
    shape: Literal["rectangle", "i_section"]
    width_mm: float | None = Field(default=None, gt=0)
    height_mm: float = Field(gt=0)
    flange_width_mm: float | None = Field(default=None, gt=0)
    flange_thickness_mm: float | None = Field(default=None, gt=0)
    web_thickness_mm: float | None = Field(default=None, gt=0)
    density_kg_m3: float = Field(default=7850, gt=0)



class SteelMemberCheckRequest(BaseModel):
    action: Literal["tension", "compression"]
    section_designation: str = Field(min_length=1, max_length=40)
    E_MPa: float = Field(default=200000.0, gt=0)
    Fy_MPa: float = Field(gt=0)
    Fu_MPa: float | None = Field(default=None, gt=0)
    required_axial_kN: float = Field(gt=0)
    effective_net_area_mm2: float | None = Field(default=None, gt=0)
    Kx: float = Field(default=1.0, gt=0, le=10)
    Ky: float = Field(default=1.0, gt=0, le=10)
    Lx_mm: float | None = Field(default=None, gt=0)
    Ly_mm: float | None = Field(default=None, gt=0)
    nonslender_elements_confirmed: bool = False

    @model_validator(mode="after")
    def validate_check_inputs(self):
        if self.action == "tension":
            if self.Fu_MPa is not None and self.Fu_MPa < self.Fy_MPa:
                raise ValueError("Fu_MPa must be greater than or equal to Fy_MPa")
            if self.effective_net_area_mm2 is not None and self.Fu_MPa is None:
                raise ValueError("Fu_MPa is required when effective net area is provided")
        if self.action == "compression":
            if self.Lx_mm is None or self.Ly_mm is None:
                raise ValueError("Both effective unbraced lengths Lx_mm and Ly_mm are required")
            if not self.nonslender_elements_confirmed:
                raise ValueError("Confirm that all compression elements are nonslender per AISC 360-22 Table B4.1a")
        return self


def _read_section_catalog() -> list[dict]:
    catalog_path = Path(__file__).with_name("section_catalog.json")
    try:
        return json.loads(catalog_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(500, "Section catalog data could not be loaded") from exc


def _aisc_e3_fcr(E_MPa: float, Fy_MPa: float, effective_slenderness: float) -> tuple[float, float]:
    """AISC 360-22 E3 flexural buckling stress; returns (Fe, Fcr), MPa."""
    if effective_slenderness <= 0:
        raise ValueError("Effective slenderness must be positive")
    Fe = (np.pi ** 2) * E_MPa / (effective_slenderness ** 2)
    if Fy_MPa / Fe <= 2.25:
        Fcr = (0.658 ** (Fy_MPa / Fe)) * Fy_MPa
    else:
        Fcr = 0.877 * Fe
    return float(Fe), float(Fcr)


def check_steel_member(req: SteelMemberCheckRequest):
    """Limited AISC 360-22 LRFD axial check for selected catalog I/HE shapes."""
    matches = [item for item in _read_section_catalog() if item["designation"] == req.section_designation]
    if not matches:
        raise HTTPException(404, f"Section '{req.section_designation}' is not in the section catalog")
    section = matches[0]
    if not section.get("analysis_ready", False):
        raise HTTPException(422, "This section family is not yet supported by the current analysis/design model")

    Ag = float(section["area_mm2"])
    common = {
        "standard": "ANSI/AISC 360-22",
        "design_method": "LRFD",
        "section": section["designation"],
        "Ag_mm2": Ag,
        "material": {"E_MPa": req.E_MPa, "Fy_MPa": req.Fy_MPa, "Fu_MPa": req.Fu_MPa},
        "resistance_factors": {"tension_yielding": 0.90, "tension_rupture": 0.75, "compression": 0.90},
        "source_url": "https://www.aisc.org/aisc/publications/current-standards/aisc-360",
    }

    if req.action == "tension":
        yield_nominal_kN = req.Fy_MPa * Ag / 1000.0
        yield_design_kN = 0.90 * yield_nominal_kN
        checks = [{
            "limit_state": "Tensile yielding of gross section (AISC D2-1)",
            "nominal_strength_kN": yield_nominal_kN,
            "available_strength_kN": yield_design_kN,
            "utilization": req.required_axial_kN / yield_design_kN,
            "status": "PASS" if req.required_axial_kN <= yield_design_kN else "FAIL",
        }]
        warnings = [
            "Net-section rupture can only be checked when the effective net area Ae is provided.",
            "Connection block shear, gusset/connection design, fatigue and tension-flexure interaction are not included.",
        ]
        governing_strength = yield_design_kN
        if req.effective_net_area_mm2 is not None:
            if req.effective_net_area_mm2 > Ag:
                raise HTTPException(422, "Effective net area Ae cannot exceed gross area Ag")
            rupture_nominal_kN = req.Fu_MPa * req.effective_net_area_mm2 / 1000.0
            rupture_design_kN = 0.75 * rupture_nominal_kN
            checks.append({
                "limit_state": "Tensile rupture of effective net section (AISC D2-2)",
                "nominal_strength_kN": rupture_nominal_kN,
                "available_strength_kN": rupture_design_kN,
                "utilization": req.required_axial_kN / rupture_design_kN,
                "status": "PASS" if req.required_axial_kN <= rupture_design_kN else "FAIL",
            })
            governing_strength = min(yield_design_kN, rupture_design_kN)
            warnings.remove("Net-section rupture can only be checked when the effective net area Ae is provided.")
        controlling = min(checks, key=lambda item: item["available_strength_kN"])
        utilization = req.required_axial_kN / governing_strength
        overall_status = "LIMIT_STATES_PASS_REVIEW_REQUIRED" if all(x["status"] == "PASS" for x in checks) else "FAIL"
        return {
            **common,
            "action": "tension",
            "required_axial_kN": req.required_axial_kN,
            "checks": checks,
            "governing_limit_state": controlling["limit_state"],
            "governing_available_strength_kN": governing_strength,
            "governing_utilization": utilization,
            "implemented_limit_state_status": "PASS" if overall_status != "FAIL" else "FAIL",
            "overall_design_status": overall_status,
            "warnings": warnings,
            "not_evaluated": ["connection strength and block shear", "fatigue", "combined axial force and flexure", "stability effects and load combinations"],
        }

    rx = float(np.sqrt(float(section["Ix_mm4"]) / Ag))
    ry = float(np.sqrt(float(section["Iy_mm4"]) / Ag))
    lambda_x = req.Kx * req.Lx_mm / rx
    lambda_y = req.Ky * req.Ly_mm / ry
    Fe_x, Fcr_x = _aisc_e3_fcr(req.E_MPa, req.Fy_MPa, lambda_x)
    Fe_y, Fcr_y = _aisc_e3_fcr(req.E_MPa, req.Fy_MPa, lambda_y)
    phiPn_x = 0.90 * Fcr_x * Ag / 1000.0
    phiPn_y = 0.90 * Fcr_y * Ag / 1000.0
    axis_checks = [
        {"axis": "x", "r_mm": rx, "K": req.Kx, "L_mm": req.Lx_mm, "KL_over_r": lambda_x, "Fe_MPa": Fe_x, "Fcr_MPa": Fcr_x, "available_strength_kN": phiPn_x},
        {"axis": "y", "r_mm": ry, "K": req.Ky, "L_mm": req.Ly_mm, "KL_over_r": lambda_y, "Fe_MPa": Fe_y, "Fcr_MPa": Fcr_y, "available_strength_kN": phiPn_y},
    ]
    controlling_axis = min(axis_checks, key=lambda item: item["available_strength_kN"])
    utilization = req.required_axial_kN / controlling_axis["available_strength_kN"]
    status = "PASS" if utilization <= 1.0 else "FAIL"
    warnings = [
        "This calculation covers flexural buckling under AISC 360-22 Section E3 only.",
        "Torsional and flexural-torsional buckling under AISC 360-22 Section E4 is not evaluated; it may govern.",
        "The user must verify nonslender-element limits per AISC 360-22 Table B4.1a and applicability of E3.",
        "Effective lengths and K factors must come from an appropriate stability analysis/design method; K=1.0 is not an automatic assumption.",
        "Second-order effects, frame stability, residual stresses beyond the AISC E3 curve, connection restraint and combined axial-flexural interaction are not evaluated.",
    ]
    if max(lambda_x, lambda_y) > 200:
        warnings.append("At least one KL/r exceeds the AISC E2 user-note preferred value of 200; review member slenderness and analysis assumptions.")
    return {
        **common,
        "action": "compression",
        "required_axial_kN": req.required_axial_kN,
        "axis_checks": axis_checks,
        "governing_axis": controlling_axis["axis"],
        "governing_available_strength_kN": controlling_axis["available_strength_kN"],
        "governing_utilization": utilization,
        "implemented_limit_state_status": status,
        "overall_design_status": "INCOMPLETE_REVIEW_REQUIRED",
        "warnings": warnings,
        "not_evaluated": ["torsional and flexural-torsional buckling (AISC E4)", "local buckling of slender elements (AISC E7)", "combined axial force and flexure (AISC H1)", "frame stability and second-order effects (AISC Chapter C)", "connection design and load combinations"],
    }

def frame_element(E: float, A: float, I: float, L: float) -> np.ndarray:
    EA_L = E * A / L
    EI = E * I
    L2, L3 = L * L, L * L * L
    return np.array([
        [EA_L, 0, 0, -EA_L, 0, 0],
        [0, 12*EI/L3, 6*EI/L2, 0, -12*EI/L3, 6*EI/L2],
        [0, 6*EI/L2, 4*EI/L, 0, -6*EI/L2, 2*EI/L],
        [-EA_L, 0, 0, EA_L, 0, 0],
        [0, -12*EI/L3, -6*EI/L2, 0, 12*EI/L3, -6*EI/L2],
        [0, 6*EI/L2, 2*EI/L, 0, -6*EI/L2, 4*EI/L]
    ], dtype=float)

def transform(c: float, s: float) -> np.ndarray:
    return np.array([
        [c,s,0,0,0,0],[-s,c,0,0,0,0],[0,0,1,0,0,0],
        [0,0,0,c,s,0],[0,0,0,-s,c,0],[0,0,0,0,0,1]
    ], dtype=float)

def uniform_local_load(qx: float, qy: float, length: float) -> np.ndarray:
    """Consistent nodal load vector for uniform local-axis loads; force/length."""
    return np.array([
        qx*length/2, qy*length/2, qy*length**2/12,
        qx*length/2, qy*length/2, -qy*length**2/12
    ], dtype=float)

@app.post("/api/materials/validate")
def validate_material(material: Material):
    """Validate and normalize user-defined material properties; values are not persisted."""
    return {
        "valid": True,
        "material": material.model_dump(),
        "units_note": "E, fy, fu and fc are in MPa; density is kg/m3; poisson is dimensionless; alpha_per_C is 1/°C."
    }


@app.get("/api/sections/catalog")
def get_section_catalog(search: str | None = None, family: str | None = None, analysis_ready: bool | None = None):
    """Return a curated starter set of manufacturer-published section dimensions and properties."""
    catalog_path = Path(__file__).with_name("section_catalog.json")
    try:
        sections = json.loads(catalog_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(500, "Section catalog data could not be loaded") from exc
    if search:
        term = search.strip().casefold()
        sections = [item for item in sections if term in item["designation"].casefold() or term in item["family"].casefold()]
    if family:
        family_key = family.strip().casefold()
        sections = [item for item in sections if item["family"].casefold() == family_key]
    if analysis_ready is not None:
        sections = [item for item in sections if item["analysis_ready"] is analysis_ready]
    return {
        "count": len(sections),
        "sections": sections,
        "units": {"dimensions": "mm", "area": "mm2", "inertia": "mm4", "mass": "kg/m"},
        "note": "Curated starter catalog, not a complete national or international section database. Verify the exact supplier, product series and current datasheet before design use."
    }


@app.post("/api/design/steel/axial-check")
def api_check_steel_member(req: SteelMemberCheckRequest):
    return check_steel_member(req)


@app.post("/api/sections/compute")
def compute_section(req: SectionRequest):
    """Compute geometric properties for idealized prismatic sections; dimensions in mm."""
    if req.shape == "rectangle":
        if req.width_mm is None:
            raise HTTPException(400, "width_mm is required for a rectangle")
        b, h = req.width_mm, req.height_mm
        area = b * h
        ix = b * h**3 / 12.0
        iy = h * b**3 / 12.0
    else:
        required = (req.flange_width_mm, req.flange_thickness_mm, req.web_thickness_mm)
        if any(value is None for value in required):
            raise HTTPException(400, "I-section requires flange_width_mm, flange_thickness_mm and web_thickness_mm")
        bf, tf, tw, h = req.flange_width_mm, req.flange_thickness_mm, req.web_thickness_mm, req.height_mm
        if 2 * tf >= h or tw >= bf:
            raise HTTPException(400, "I-section dimensions are geometrically invalid")
        area = 2 * bf * tf + (h - 2 * tf) * tw
        ix = (bf * h**3 - (bf - tw) * (h - 2 * tf)**3) / 12.0
        iy = (2 * tf * bf**3 + (h - 2 * tf) * tw**3) / 12.0
    area_m2 = area * 1e-6
    mass_per_m = area_m2 * req.density_kg_m3
    outer_width = req.width_mm if req.shape == "rectangle" else req.flange_width_mm
    zx = ix / (req.height_mm / 2.0)
    zy = iy / (outer_width / 2.0)
    rx = float(np.sqrt(ix / area))
    ry = float(np.sqrt(iy / area))
    return {
        "shape": req.shape,
        "area_mm2": area,
        "Ix_mm4": ix,
        "Iy_mm4": iy,
        "Zx_mm3": zx,
        "Zy_mm3": zy,
        "rx_mm": rx,
        "ry_mm": ry,
        "mass_kg_m": mass_per_m,
        "self_weight_kN_m": mass_per_m * 9.80665 / 1000.0,
        "units_note": "Idealized sharp-corner geometry; dimensions in mm, inertias about centroidal principal axes. Excludes fillets, tapers, holes and manufacturing tolerances."
    }

@app.get("/health")
def health():
    return {"ok": True, "service": "Structura AI Analysis API", "version": "0.8.0"}

@app.post("/api/solve")
def solve(req: SolveRequest):
    nodes = req.model.nodes
    members = req.model.members
    if len(nodes) < 2 or not members:
        raise HTTPException(400, "Model requires at least two nodes and one member")
    ids = [n.id for n in nodes]
    if len(set(ids)) != len(ids):
        raise HTTPException(400, "Node IDs must be unique")
    member_ids = [m.id for m in members]
    if len(set(member_ids)) != len(member_ids):
        raise HTTPException(400, "Member IDs must be unique")
    index = {node_id: i for i, node_id in enumerate(ids)}
    member_index = {member_id: i for i, member_id in enumerate(member_ids)}
    ndof = 3 * len(nodes)
    K = np.zeros((ndof, ndof), dtype=float)
    F = np.zeros(ndof, dtype=float)
    element_data = []
    assigned_ids = [item.member_id for item in req.member_properties]
    if len(set(assigned_ids)) != len(assigned_ids):
        raise HTTPException(400, "Each member may have only one assigned property set")
    unknown_assignments = set(assigned_ids) - set(member_ids)
    if unknown_assignments:
        raise HTTPException(400, f"Member properties reference unknown members: {sorted(unknown_assignments)}")
    assigned_properties = {item.member_id: item for item in req.member_properties}
    for m in members:
        if m.i not in index or m.j not in index or m.i == m.j:
            raise HTTPException(400, f"Invalid connectivity in member {m.id}")
        ni, nj = nodes[index[m.i]], nodes[index[m.j]]
        dx, dy = nj.x-ni.x, nj.y-ni.y
        L = float(np.hypot(dx, dy))
        if L <= 1e-9:
            raise HTTPException(400, f"Zero-length member {m.id}")
        assigned = assigned_properties.get(m.id)
        if assigned is not None:
            E, A, I = assigned.E_Pa, assigned.A_m2, assigned.I_m4
        else:
            E = req.properties.E
            A = req.properties.A_column if m.kind == "column" else req.properties.A_beam
            I = req.properties.I_column if m.kind == "column" else req.properties.I_beam
        c, s = dx/L, dy/L
        T = transform(c, s)
        kl = frame_element(E, A, I, L)
        kg = T.T @ kl @ T
        dofs = [3*index[m.i],3*index[m.i]+1,3*index[m.i]+2,3*index[m.j],3*index[m.j]+1,3*index[m.j]+2]
        K[np.ix_(dofs,dofs)] += kg
        element_data.append((m, dofs, T, kl, L))
    element_loads: dict[int, np.ndarray] = {}
    for load in req.model.member_loads:
        if load.member not in member_index:
            raise HTTPException(400, f"Member load references unknown member {load.member}")
        if load.member in element_loads:
            element_loads[load.member] += [load.qx, load.qy]
        else:
            element_loads[load.member] = np.array([load.qx, load.qy], dtype=float)
    for m, dofs, T, kl, L in element_data:
        q = element_loads.get(m.id)
        if q is not None:
            F[dofs] += T.T @ uniform_local_load(float(q[0]), float(q[1]), L)
    for load in req.model.loads:
        if load.node not in index:
            raise HTTPException(400, f"Load references unknown node {load.node}")
        k = 3 * index[load.node]
        F[k:k+3] += [load.fx, load.fy, load.mz]

    fixed = set()
    restrained_nodes = set()
    if req.model.restraints:
        restraint_ids = [r.node for r in req.model.restraints]
        if len(set(restraint_ids)) != len(restraint_ids):
            raise HTTPException(400, "Each node may have only one restraint definition")
        for restraint in req.model.restraints:
            if restraint.node not in index:
                raise HTTPException(400, f"Restraint references unknown node {restraint.node}")
            k = 3 * index[restraint.node]
            dofs = [k + offset for offset, active in enumerate((restraint.ux, restraint.uy, restraint.rz)) if active]
            fixed.update(dofs)
            if dofs:
                restrained_nodes.add(restraint.node)
    else:
        # Backward compatibility: legacy supports restrain ux, uy and rz.
        for node_id in req.model.supports:
            if node_id not in index:
                raise HTTPException(400, f"Support references unknown node {node_id}")
            k = 3 * index[node_id]
            fixed.update([k, k+1, k+2])
            restrained_nodes.add(node_id)
    fixed = sorted(fixed)
    if not fixed:
        raise HTTPException(400, "At least one restrained degree of freedom is required")
    free = np.array([i for i in range(ndof) if i not in set(fixed)], dtype=int)
    if len(free) == 0:
        raise HTTPException(400, "No free degrees of freedom")
    Kff = K[np.ix_(free, free)]
    try:
        cond = float(np.linalg.cond(Kff))
        if not np.isfinite(cond) or cond > 1e14:
            raise np.linalg.LinAlgError("Ill-conditioned stiffness matrix")
        uf = np.linalg.solve(Kff, F[free])
    except np.linalg.LinAlgError:
        raise HTTPException(422, "Model is unstable or numerically ill-conditioned. Check supports, connectivity and properties.")
    U = np.zeros(ndof, dtype=float)
    U[free] = uf
    reactions = K @ U - F
    member_forces = []
    for m, dofs, T, kl, L in element_data:
        ul = T @ U[dofs]
        q = element_loads.get(m.id)
        feq = uniform_local_load(float(q[0]), float(q[1]), L) if q is not None else np.zeros(6)
        end_forces = kl @ ul - feq
        qx = float(q[0]) if q is not None else 0.0
        qy = float(q[1]) if q is not None else 0.0
        stations = []
        for station in np.linspace(0.0, L, 21):
            x = float(station)
            stations.append({
                "x": x,
                "N": float(-end_forces[0] - qx*x),
                "V": float(-end_forces[1] - qy*x),
                "M": float(-end_forces[2] + end_forces[1]*x + qy*x*x/2.0)
            })
        member_forces.append({
            "member": m.id,
            "length": L,
            "local_end_forces": [float(x) for x in end_forces],
            "force_diagram": stations
        })
    translations = [float(np.hypot(U[3*i], U[3*i+1])) for i in range(len(nodes))]
    return {
        "analysis_type": "linear_elastic_2d_frame",
        "member_properties_used": [{"member_id": m.member_id, "material_name": m.material_name, "E_Pa": m.E_Pa, "A_m2": m.A_m2, "I_m4": m.I_m4, "section_name": m.section_name} for m in req.member_properties],
        "dof_count": ndof,
        "restrained_dof_count": len(fixed),
        "max_translation_mm": max(translations, default=0.0) * 1000.0,
        "max_rotation_rad": max((abs(float(U[3*i+2])) for i in range(len(nodes))), default=0.0),
        "displacements": [{"node": node.id, "ux": float(U[3*i]), "uy": float(U[3*i+1]), "rz": float(U[3*i+2])} for i,node in enumerate(nodes)],
        "reactions": [{"node": node.id, "rx": float(reactions[3*i]), "ry": float(reactions[3*i+1]), "mz": float(reactions[3*i+2])} for i,node in enumerate(nodes) if node.id in restrained_nodes],
        "member_forces": member_forces,
        "matrix_condition_number": cond,
        "units_note": "Use a consistent unit system. Member qx/qy are uniform local-axis forces per length. Restraints independently constrain global ux, uy and rz. Legacy supports fully restrain all three DOFs."
    }
