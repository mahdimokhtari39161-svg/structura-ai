import math
import pytest
from fastapi import HTTPException

from main import ModelData, Node, Member, Load, MemberLoad, Restraint, Properties, SolveRequest, solve


def make_properties(E=200e9, I=8e-6):
    return Properties(E=E, A_column=0.01, I_column=I, A_beam=0.01, I_beam=I)


def test_cantilever_tip_load_matches_euler_bernoulli_solution():
    length, E, I, tip_load = 3.0, 200e9, 8e-6, -1000.0
    request = SolveRequest(
        model=ModelData(
            nodes=[Node(id=1, x=0.0, y=0.0), Node(id=2, x=length, y=0.0)],
            members=[Member(id=1, i=1, j=2, kind="beam")],
            supports=[1],
            loads=[Load(node=2, fy=tip_load)],
        ),
        properties=make_properties(E, I),
    )
    result = solve(request)
    tip = next(item for item in result["displacements"] if item["node"] == 2)
    expected_deflection = abs(tip_load) * length**3 / (3 * E * I)
    expected_rotation = abs(tip_load) * length**2 / (2 * E * I)
    assert math.isclose(abs(tip["uy"]), expected_deflection, rel_tol=1e-9)
    assert math.isclose(abs(tip["rz"]), expected_rotation, rel_tol=1e-9)
    support = next(item for item in result["reactions"] if item["node"] == 1)
    assert math.isclose(support["ry"], -tip_load, rel_tol=1e-9)
    assert math.isclose(abs(support["mz"]), abs(tip_load) * length, rel_tol=1e-9)
    diagram = next(item for item in result["member_forces"] if item["member"] == 1)["force_diagram"]
    assert len(diagram) == 21
    assert math.isclose(abs(diagram[0]["V"]), abs(tip_load), rel_tol=1e-9)
    assert math.isclose(abs(diagram[0]["M"]), abs(tip_load) * length, rel_tol=1e-9)
    assert math.isclose(diagram[-1]["V"], diagram[0]["V"], rel_tol=1e-9)
    assert math.isclose(diagram[-1]["M"], 0.0, abs_tol=1e-8)


def test_cantilever_uniform_member_load_matches_closed_form_solution():
    length, E, I, qy = 4.0, 200e9, 8e-6, -2500.0
    request = SolveRequest(
        model=ModelData(
            nodes=[Node(id=10, x=0.0, y=0.0), Node(id=20, x=length, y=0.0)],
            members=[Member(id=7, i=10, j=20, kind="beam")],
            supports=[10],
            loads=[],
            member_loads=[MemberLoad(member=7, qy=qy)],
        ),
        properties=make_properties(E, I),
    )
    result = solve(request)
    tip = next(item for item in result["displacements"] if item["node"] == 20)
    expected_deflection = abs(qy) * length**4 / (8 * E * I)
    expected_rotation = abs(qy) * length**3 / (6 * E * I)
    assert math.isclose(abs(tip["uy"]), expected_deflection, rel_tol=1e-9)
    assert math.isclose(abs(tip["rz"]), expected_rotation, rel_tol=1e-9)
    support = next(item for item in result["reactions"] if item["node"] == 10)
    assert math.isclose(support["ry"], -qy * length, rel_tol=1e-9)
    assert math.isclose(abs(support["mz"]), abs(qy) * length**2 / 2, rel_tol=1e-9)
    diagram = next(item for item in result["member_forces"] if item["member"] == 7)["force_diagram"]
    assert len(diagram) == 21
    assert math.isclose(abs(diagram[0]["V"]), abs(qy) * length, rel_tol=1e-9)
    assert math.isclose(abs(diagram[0]["M"]), abs(qy) * length**2 / 2, rel_tol=1e-9)
    assert math.isclose(diagram[-1]["V"], 0.0, abs_tol=1e-8)
    assert math.isclose(diagram[-1]["M"], 0.0, abs_tol=1e-8)


def test_pinned_roller_beam_has_independent_restraints_and_balanced_reactions():
    length, E, I, point_load = 5.0, 200e9, 8e-6, -1000.0
    request = SolveRequest(
        model=ModelData(
            nodes=[
                Node(id=1, x=0.0, y=0.0),
                Node(id=2, x=length / 2, y=0.0),
                Node(id=3, x=length, y=0.0),
            ],
            members=[
                Member(id=1, i=1, j=2, kind="beam"),
                Member(id=2, i=2, j=3, kind="beam"),
            ],
            supports=[],
            restraints=[
                Restraint(node=1, ux=True, uy=True, rz=False),
                Restraint(node=3, ux=False, uy=True, rz=False),
            ],
            loads=[Load(node=2, fy=point_load)],
        ),
        properties=make_properties(E, I),
    )
    result = solve(request)
    r1 = next(item for item in result["reactions"] if item["node"] == 1)
    r3 = next(item for item in result["reactions"] if item["node"] == 3)
    assert math.isclose(r1["ry"], -point_load / 2, rel_tol=1e-9)
    assert math.isclose(r3["ry"], -point_load / 2, rel_tol=1e-9)
    assert math.isclose(r1["mz"], 0.0, abs_tol=1e-8)
    assert math.isclose(r3["mz"], 0.0, abs_tol=1e-8)


def test_restraint_rejects_unknown_node():
    request = SolveRequest(
        model=ModelData(
            nodes=[Node(id=1, x=0.0, y=0.0), Node(id=2, x=1.0, y=0.0)],
            members=[Member(id=1, i=1, j=2, kind="beam")],
            loads=[],
            restraints=[Restraint(node=99, ux=True, uy=True, rz=True)],
        ),
        properties=make_properties(),
    )
    with pytest.raises(HTTPException):
        solve(request)


def test_rectangular_section_properties_are_consistent():
    from main import SectionRequest, compute_section
    result = compute_section(SectionRequest(shape="rectangle", width_mm=100.0, height_mm=200.0))
    assert math.isclose(result["area_mm2"], 20000.0)
    assert math.isclose(result["Ix_mm4"], 100.0 * 200.0**3 / 12.0)
    assert math.isclose(result["Iy_mm4"], 200.0 * 100.0**3 / 12.0)
    assert result["mass_kg_m"] > 0
    assert result["self_weight_kN_m"] > 0
    assert math.isclose(result["Zx_mm3"], result["Ix_mm4"] / 100.0)
    assert math.isclose(result["Zy_mm3"], result["Iy_mm4"] / 50.0)
    assert math.isclose(result["rx_mm"] ** 2, result["Ix_mm4"] / result["area_mm2"])


def test_i_section_properties_and_invalid_geometry():
    from main import SectionRequest, compute_section
    from fastapi import HTTPException
    result = compute_section(SectionRequest(
        shape="i_section", height_mm=300.0, flange_width_mm=150.0,
        flange_thickness_mm=12.0, web_thickness_mm=8.0
    ))
    expected_area = 2 * 150 * 12 + (300 - 24) * 8
    assert math.isclose(result["area_mm2"], expected_area)
    assert result["Ix_mm4"] > result["Iy_mm4"] > 0
    assert math.isclose(result["Zx_mm3"], result["Ix_mm4"] / 150.0)
    assert math.isclose(result["Zy_mm3"], result["Iy_mm4"] / 75.0)
    assert result["rx_mm"] > result["ry_mm"] > 0
    with pytest.raises(HTTPException):
        compute_section(SectionRequest(
            shape="i_section", height_mm=20.0, flange_width_mm=100.0,
            flange_thickness_mm=11.0, web_thickness_mm=8.0
        ))



def test_steel_material_requires_consistent_strength_properties():
    from main import Material
    material = Material(
        name="Steel test", kind="steel", E_MPa=200000,
        density_kg_m3=7850, poisson=0.3, fy_MPa=240, fu_MPa=360
    )
    assert material.fu_MPa >= material.fy_MPa


def test_concrete_material_requires_compressive_strength():
    from main import Material
    material = Material(
        name="Concrete test", kind="concrete", E_MPa=25000,
        density_kg_m3=2400, poisson=0.2, fc_MPa=25
    )
    assert material.fc_MPa == 25


def test_steel_material_rejects_ultimate_strength_below_yield():
    from pydantic import ValidationError
    from main import Material
    with pytest.raises(ValidationError):
        Material(
            name="Invalid steel", kind="steel", E_MPa=200000,
            density_kg_m3=7850, poisson=0.3, fy_MPa=360, fu_MPa=240
        )


def test_concrete_material_rejects_missing_fc():
    from pydantic import ValidationError
    from main import Material
    with pytest.raises(ValidationError):
        Material(
            name="Invalid concrete", kind="concrete", E_MPa=25000,
            density_kg_m3=2400, poisson=0.2
        )



def test_member_specific_material_and_section_override_changes_stiffness():
    from main import MemberProperties
    length, E, I, tip_load = 3.0, 200e9, 8e-6, -1000.0
    request = SolveRequest(
        model=ModelData(
            nodes=[Node(id=1, x=0.0, y=0.0), Node(id=2, x=length, y=0.0)],
            members=[Member(id=1, i=1, j=2, kind="beam")],
            supports=[1], loads=[Load(node=2, fy=tip_load)],
        ),
        properties=make_properties(),
        member_properties=[MemberProperties(
            member_id=1, material_name="Test steel", E_Pa=E, A_m2=0.01, I_m4=I
        )],
    )
    result = solve(request)
    tip = next(item for item in result["displacements"] if item["node"] == 2)
    expected = abs(tip_load) * length**3 / (3 * E * I)
    assert math.isclose(abs(tip["uy"]), expected, rel_tol=1e-9)
    assert result["member_properties_used"][0]["material_name"] == "Test steel"


def test_member_property_assignment_rejects_unknown_member():
    from main import MemberProperties
    request = SolveRequest(
        model=ModelData(
            nodes=[Node(id=1, x=0.0, y=0.0), Node(id=2, x=1.0, y=0.0)],
            members=[Member(id=1, i=1, j=2, kind="beam")],
            supports=[1], loads=[],
        ),
        properties=make_properties(),
        member_properties=[MemberProperties(
            member_id=99, material_name="Unknown", E_Pa=200e9, A_m2=0.01, I_m4=1e-5
        )],
    )
    with pytest.raises(HTTPException):
        solve(request)


def test_duplicate_member_property_assignments_are_rejected():
    from main import MemberProperties
    assignment = MemberProperties(member_id=1, material_name="Steel", E_Pa=200e9, A_m2=0.01, I_m4=1e-5)
    request = SolveRequest(
        model=ModelData(
            nodes=[Node(id=1, x=0.0, y=0.0), Node(id=2, x=1.0, y=0.0)],
            members=[Member(id=1, i=1, j=2, kind="beam")],
            supports=[1], loads=[],
        ),
        properties=make_properties(),
        member_properties=[assignment, assignment],
    )
    with pytest.raises(HTTPException):
        solve(request)



def test_section_catalog_contains_source_traced_symmetric_profiles():
    from main import get_section_catalog
    result = get_section_catalog()
    assert result["count"] >= 5
    ipe200 = next(item for item in result["sections"] if item["designation"] == "IPE 200")
    assert ipe200["area_mm2"] == 2850
    assert ipe200["Ix_mm4"] == 19400000
    assert ipe200["Iy_mm4"] == 1420000
    assert ipe200["analysis_ready"] is True
    assert "orangebook.arcelormittal.com" in ipe200["source_url"]


def test_asymmetric_channel_is_not_enabled_for_current_frame_solver():
    from main import get_section_catalog
    result = get_section_catalog(family="UPE")
    assert result["count"] == 1
    assert result["sections"][0]["designation"] == "UPE 200"
    assert result["sections"][0]["analysis_ready"] is False


def test_section_catalog_search_and_analysis_filter():
    from main import get_section_catalog
    result = get_section_catalog(search="HE 200", analysis_ready=True)
    names = {item["designation"] for item in result["sections"]}
    assert names == {"HE 200 A", "HE 200 B"}



def test_aisc_tension_check_gross_yield_and_net_rupture_govern():
    from main import SteelMemberCheckRequest, check_steel_member
    request = SteelMemberCheckRequest(
        action="tension", section_designation="IPE 200",
        E_MPa=200000, Fy_MPa=345, Fu_MPa=450,
        required_axial_kN=500, effective_net_area_mm2=2300
    )
    result = check_steel_member(request)
    assert result["standard"] == "ANSI/AISC 360-22"
    assert math.isclose(result["checks"][0]["available_strength_kN"], 0.9 * 345 * 2850 / 1000)
    assert math.isclose(result["checks"][1]["available_strength_kN"], 0.75 * 450 * 2300 / 1000)
    assert result["governing_limit_state"].startswith("Tensile rupture")
    assert result["implemented_limit_state_status"] == "PASS"
    assert result["overall_design_status"] == "LIMIT_STATES_PASS_REVIEW_REQUIRED"


def test_aisc_compression_check_uses_both_principal_axes_and_reports_incomplete_scope():
    from main import SteelMemberCheckRequest, check_steel_member
    request = SteelMemberCheckRequest(
        action="compression", section_designation="IPE 200",
        E_MPa=200000, Fy_MPa=345, required_axial_kN=100,
        Kx=1.0, Ky=1.0, Lx_mm=3000, Ly_mm=3000,
        nonslender_elements_confirmed=True
    )
    result = check_steel_member(request)
    assert len(result["axis_checks"]) == 2
    assert result["governing_axis"] == "y"
    assert result["governing_utilization"] < 1.0
    assert result["implemented_limit_state_status"] == "PASS"
    assert result["overall_design_status"] == "INCOMPLETE_REVIEW_REQUIRED"
    assert any("AISC 360-22 Section E4" in warning for warning in result["warnings"])


def test_aisc_compression_rejects_unconfirmed_nonslender_elements():
    from pydantic import ValidationError
    from main import SteelMemberCheckRequest
    with pytest.raises(ValidationError):
        SteelMemberCheckRequest(
            action="compression", section_designation="IPE 200",
            Fy_MPa=345, required_axial_kN=100,
            Lx_mm=3000, Ly_mm=3000
        )


def test_aisc_tension_without_effective_net_area_is_explicitly_incomplete():
    from main import SteelMemberCheckRequest, check_steel_member
    result = check_steel_member(SteelMemberCheckRequest(
        action="tension", section_designation="IPE 200",
        Fy_MPa=345, Fu_MPa=450, required_axial_kN=100
    ))
    assert len(result["checks"]) == 1
    assert any("effective net area Ae" in warning for warning in result["warnings"])
    assert result["overall_design_status"] == "LIMIT_STATES_PASS_REVIEW_REQUIRED"


def test_aisc_axial_check_rejects_unsupported_asymmetric_section():
    from fastapi import HTTPException
    from main import SteelMemberCheckRequest, check_steel_member
    with pytest.raises(HTTPException):
        check_steel_member(SteelMemberCheckRequest(
            action="compression", section_designation="UPE 200",
            Fy_MPa=345, required_axial_kN=100,
            Lx_mm=3000, Ly_mm=3000, nonslender_elements_confirmed=True
        ))
