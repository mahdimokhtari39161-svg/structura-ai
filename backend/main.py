from __future__ import annotations
from typing import Literal
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

app = FastAPI(title="Structura AI Analysis API", version="0.4.0")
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

class SolveRequest(BaseModel):
    model: ModelData
    properties: Properties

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

@app.get("/health")
def health():
    return {"ok": True, "service": "Structura AI Analysis API", "version": "0.4.0"}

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
    for m in members:
        if m.i not in index or m.j not in index or m.i == m.j:
            raise HTTPException(400, f"Invalid connectivity in member {m.id}")
        ni, nj = nodes[index[m.i]], nodes[index[m.j]]
        dx, dy = nj.x-ni.x, nj.y-ni.y
        L = float(np.hypot(dx, dy))
        if L <= 1e-9:
            raise HTTPException(400, f"Zero-length member {m.id}")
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
