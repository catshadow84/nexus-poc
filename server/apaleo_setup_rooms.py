"""Create the catalog's extra room types in Apaleo: units and a Flexible rate plan
for Twin, Junior Suite and Suite (see docs/APALEO_SETUP.md).

Run from the project folder:
    python -m server.apaleo_setup_rooms           # dry run: prints what it would do
    python -m server.apaleo_setup_rooms --apply   # creates what is missing

Safe to run again: units and rate plans that already exist are skipped. The unit
groups themselves (TWN, JST, STE) must already exist. Settings are copied from
the Flexible Double rate plan so the new plans behave the same way.
"""

import asyncio
import json
import sys

from .apaleo import close_client, get_client
from .seed_rooms import JUNIOR_SUITE, SUITE, TWIN, build_catalog

TEMPLATE_RATE_PLAN = "FLEX-DBL"  # copied; prefixed with the property id
BASE_RATE_PLAN = "FLEX-SGL"  # the new plans are priced from this one

# room type -> (unit group code, price above Flexible Single, German name)
NEW_TYPES = {
    TWIN: ("TWN", 40.0, "Zweibettzimmer"),
    JUNIOR_SUITE: ("JST", 90.0, "Junior Suite"),
    SUITE: ("STE", 170.0, "Suite"),
}
EXTRA_ADULT = 10.0  # surcharge per adult after the first, as Flexible Double does


async def main(apply: bool) -> None:
    client = get_client()
    p = client.property_id
    try:
        groups = {
            g["code"]: g
            for g in (await client.get("/inventory/v1/unit-groups", {"propertyId": p}))["unitGroups"]
        }
        units = (await client.get("/inventory/v1/units", {"propertyId": p, "pageSize": 500}))["units"]
        existing_units = {u["name"] for u in units}
        plans = (await client.get("/rateplan/v1/rate-plans", {"propertyId": p}))["ratePlans"]
        existing_plans = {rp["id"] for rp in plans}
        template = await client.get(
            f"/rateplan/v1/rate-plans/{p}-{TEMPLATE_RATE_PLAN}", {"languages": "all"}
        )

        catalog = build_catalog()
        actions: list[tuple[str, str, dict]] = []
        for room_type, (code, price, german) in NEW_TYPES.items():
            group = groups.get(code)
            if group is None:
                sys.exit(f"Unit group {code} ({room_type}) is missing in Apaleo; create it first.")
            max_persons = group["maxPersons"]

            for room in (r for r in catalog if r["room_type"] == room_type):
                if room["number"] in existing_units:
                    continue
                actions.append((
                    f"unit {room['number']} -> {room_type}",
                    "/inventory/v1/units",
                    {
                        "propertyId": p,
                        "unitGroupId": group["id"],
                        "name": room["number"],
                        "description": {
                            "en": f"{room_type}, floor {room['floor']}, {room['view']} view",
                            "de": f"{german}, Etage {room['floor']}",
                        },
                        "maxPersons": max_persons,
                    },
                ))

            plan_id = f"{p}-FLEX-{code}"
            if plan_id not in existing_plans:
                actions.append((
                    f"rate plan {plan_id}: Flexible Single + {price:.0f}",
                    "/rateplan/v1/rate-plans",
                    {
                        "code": "FLEX",
                        "propertyId": p,
                        "unitGroupId": group["id"],
                        "cancellationPolicyId": template["cancellationPolicy"]["id"],
                        "noShowPolicyId": template["noShowPolicy"]["id"],
                        "timeSliceDefinitionId": template["timeSliceDefinition"]["id"],
                        "channelCodes": template["channelCodes"],
                        "name": template["name"],
                        "description": template["description"],
                        "minGuaranteeType": template["minGuaranteeType"],
                        "priceCalculationMode": template["priceCalculationMode"],
                        "isSubjectToCityTax": template["isSubjectToCityTax"],
                        "bookingPeriods": template["bookingPeriods"],
                        "restrictions": template.get("restrictions"),
                        # Without the template's custom sub-account: Apaleo refuses it
                        # on new plans ("Custom accounts are disabled").
                        "accountingConfigs": [
                            {k: v for k, v in cfg.items() if k != "subAccountId"}
                            for cfg in template["accountingConfigs"]
                        ],
                        "pricingRule": {
                            "baseRatePlanId": f"{p}-{BASE_RATE_PLAN}",
                            "type": "Absolute",
                            "value": price,
                        },
                        "surcharges": [
                            {"adults": a, "type": "Absolute", "value": EXTRA_ADULT * (a - 1)}
                            for a in range(2, max_persons + 1)
                        ],
                    },
                ))

        if not actions:
            print("Nothing to do: every unit and rate plan already exists.")
            return
        for label, path, body in actions:
            if not apply:
                print(f"WOULD CREATE {label}")
                continue
            result = await client.post(path, json=body)
            print(f"CREATED {label}  (id {result.get('id', '?')})")
        if not apply:
            print(f"\n{len(actions)} items. Dry run only; add --apply to create them.")
            print("\nExample rate plan body:")
            print(json.dumps(next(b for l, _, b in actions if l.startswith("rate plan")), indent=1, ensure_ascii=False)[:1500]
                  if any(l.startswith("rate plan") for l, _, _ in actions) else "(none)")
    finally:
        await close_client()


if __name__ == "__main__":
    asyncio.run(main(apply="--apply" in sys.argv))
