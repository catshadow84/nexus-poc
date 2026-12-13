"""Check that Apaleo sells every room type in the catalog. Read-only.

Run from the project folder:  python -m server.check_apaleo_types [YYYY-MM-DD]

The date is the arrival (default: 30 days from today); the stay is 2 nights.
See docs/APALEO_SETUP.md for how to add a missing type.
"""

import asyncio
import sys
from datetime import date, timedelta

from .apaleo import close_client, get_client
from .seed_rooms import TYPES


async def main() -> None:
    arrival = date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else date.today() + timedelta(days=30)
    departure = arrival + timedelta(days=2)
    client = get_client()
    try:
        data = await client.get("/inventory/v1/unit-groups", {"propertyId": client.property_id})
        groups = {g["name"]: g for g in data.get("unitGroups", [])}

        sold: dict[str, set[int]] = {}
        for adults in range(1, 5):
            offers = await client.get_offers(
                client.property_id, arrival.isoformat(), departure.isoformat(), adults
            )
            for o in offers:
                if o.get("minGuaranteeType") == "Prepayment":
                    continue  # the app cannot book these yet
                sold.setdefault(o["unitGroup"]["name"], set()).add(adults)
    finally:
        await close_client()

    print(f"Property {client.property_id}, {arrival} to {departure}\n")
    all_ok = True
    for room_type, (_, max_guests, _, _) in TYPES.items():
        group = groups.get(room_type)
        if group is None:
            print(f"MISSING  {room_type}: no unit group with this exact name")
            all_ok = False
            continue
        adults = sorted(sold.get(room_type, ()))
        units = group.get("memberCount")
        if not adults:
            print(f"NO RATE  {room_type}: unit group exists ({units} units) but no bookable Ibe offer")
            all_ok = False
        elif max(adults) < max_guests:
            print(f"PARTIAL  {room_type}: sold for {adults} adults, catalog says up to {max_guests}")
            all_ok = False
        else:
            print(f"OK       {room_type}: {units} units, sold for {adults} adults")
    print("\nAll room types are bookable." if all_ok else "\nSee docs/APALEO_SETUP.md to fix the lines above.")


if __name__ == "__main__":
    asyncio.run(main())
