import math

from main import ModelData, Node, Member, Load, Properties, SolveRequest, solve


def test_cantilever_tip_load_matches_euler_bernoulli_solution():
    length = 3.0
    elastic_modulus = 200e9
    inertia = 8e-6
    tip_load = -1000.0

    request = SolveRequest(
        model=ModelData(
            nodes=[Node(id=1, x=0.0, y=0.0), Node(id=2, x=length, y=0.0)],
            members=[Member(id=1, i=1, j=2, kind="beam")],
            supports=[1],
            loads=[Load(node=2, fy=tip_load)],
        ),
        properties=Properties(
            E=elastic_modulus,
            A_column=0.01,
            I_column=inertia,
            A_beam=0.01,
            I_beam=inertia,
        ),
    )

    result = solve(request)
    tip = next(item for item in result["displacements"] if item["node"] == 2)
    expected_deflection = abs(tip_load) * length**3 / (3 * elastic_modulus * inertia)
    expected_rotation = abs(tip_load) * length**2 / (2 * elastic_modulus * inertia)

    assert math.isclose(abs(tip["uy"]), expected_deflection, rel_tol=1e-9)
    assert math.isclose(abs(tip["rz"]), expected_rotation, rel_tol=1e-9)

    support = next(item for item in result["reactions"] if item["node"] == 1)
    assert math.isclose(support["ry"], -tip_load, rel_tol=1e-9)
    assert math.isclose(abs(support["mz"]), abs(tip_load) * length, rel_tol=1e-9)
