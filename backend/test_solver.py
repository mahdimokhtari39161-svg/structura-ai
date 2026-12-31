import math

from main import ModelData, Node, Member, Load, MemberLoad, Properties, SolveRequest, solve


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
