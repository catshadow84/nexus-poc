# Apaleo setup for the room catalog

The room catalog (`server/seed_rooms.py`) has five room types. A room shows in the
app only if Apaleo sells its type for the dates searched, and the unit group **name**
must match the catalog's `room_type` exactly.

The sample property `BER` comes with **Single** and **Double** only. Add the other
three. Create the unit groups by hand (step 1), then let the script do steps 2 and 3:

    python -m server.apaleo_setup_rooms           # dry run
    python -m server.apaleo_setup_rooms --apply   # create what is missing

The script needs the Apaleo app (client `MOPP-SP-NEXUS`) to have the permissions
`core.units.create` and `core.rate_plans.create`. Those let the key in `.env` change
the Apaleo setup: take them away again before using a real hotel's account. New rate
plans are created without the template's custom sub-account, because Apaleo refuses
it ("Custom accounts are disabled").

| Catalog type | Rooms in catalog | Unit group code | Name (exact) | Max persons | Price vs Flexible Single |
|---|---|---|---|---|---|
| Single | 4 | SGL (exists) | Single | 1 | base |
| Double | 19 | DBL (exists) | Double | 2 | +30 (exists) |
| Twin | 8 | TWN | Twin | 2 | +40 |
| Junior Suite | 6 | JST | Junior Suite | 3 | +90 |
| Suite | 3 | STE | Suite | 4 | +170 |

## 1. Unit groups (Inventory → Unit groups → New)

For each of Twin, Junior Suite, Suite: code and name from the table, type **Bedroom**,
max persons from the table.

## 2. Units (Inventory → Units → New)

Apaleo only sells as many rooms as the group has units. Name them after the catalog
room numbers so both systems agree:

- Twin: 106, 107, 206, 207, 306, 307, 406, 407
- Junior Suite: 108, 109, 208, 209, 308, 309
- Suite: 408, 409, 410

## 3. Rate plans (Rate management → Rate plans → New)

One **Flexible** plan per new unit group, copying `BER-FLEX-DBL`:

| Setting | Value |
|---|---|
| Code / name | FLEX / Flexible (Apaleo makes the id `BER-FLEX-TWN` etc.) |
| Unit group | Twin / Junior Suite / Suite |
| Channels | Direct, **Ibe** (the app asks for Ibe offers) |
| Minimum guarantee | **Credit card**, not Prepayment (the app cannot book prepay rates yet) |
| Cancellation policy | Flexible |
| No-show policy | Non Refundable |
| Time slice | Over Night |
| Pricing | Derived from **Flexible Single (BER-FLEX-SGL)**, absolute, amount from the table |
| Booking period | until at least the last date you want to test |
| Restrictions | min advance 3 days, max advance 180 days (same as the others) |
| Accounting | VAT Reduced, Accommodation, sub-account BER-FLEX |

For Junior Suite (3) and Suite (4), check the plan allows that many adults; if
Apaleo asks for occupancy surcharges per extra adult, set them (0 is fine).

## Good to know

- The sample rate plans' booking periods end on **17 Apr 2027**, and stays must be
  3 to 180 days ahead. Searches outside that return no rooms for any type.
- Check the result with `python -m server.check_apaleo_types` (see that script).
