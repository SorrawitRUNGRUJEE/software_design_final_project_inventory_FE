# Property App — BE Integration Patch

This patch wires the existing FE workflow up to the deployed
`inventory-catalog-service` backend at:

```
https://inventory-catalog-service.onrender.com
```

## Files in this patch

| File | What changed |
|---|---|
| `.env` | New file — sets `VITE_API_BASE_URL` so axios knows where to send requests |
| `src/api.js` | Fixed env var name (was `API_BASE_URL`, must be `VITE_API_BASE_URL`); added `extractErrorMessage` helper |
| `src/PropertyWorkflow.jsx` | Replaced all mock data with real BE calls; renamed form fields to match BE DTOs; added refresh button and proper error handling |

## How to apply

Drop these three files into your existing project, **replacing** the originals:

```
property-app/
├── .env                      ← NEW
├── src/
│   ├── api.js                ← REPLACE
│   └── PropertyWorkflow.jsx  ← REPLACE
└── ...
```

Then:

```bash
npm install
npm run dev
```

Open http://localhost:5173 — you should see the four workflow cards populated
with whatever's currently in the BE (and Supabase).

If the cards are empty, that's expected — the workflow only has data once
the CEO/Payment teams start publishing events, OR you seed mock data
directly in Supabase via the SQL Editor.

## What's different from the original

### 1. Real API calls instead of mock data

Every step now hits the actual BE:

| Step | Modal saves via | List loads via |
|---|---|---|
| 1 — Inspection | `POST /api/v1/properties/{id}/examination` | `GET /api/v1/properties/surveyed` |
| 2 — Details | `POST /api/v1/properties` | `GET /api/v1/properties/bought` |
| 3 — Price | `PUT /api/v1/properties/{id}/price` | `GET /api/v1/properties/registered` |
| 4 — Finalize | `POST /api/v1/properties/{id}/finalize` | `GET /api/v1/properties/price-settled` |

After any successful action, all four lists are re-fetched. The BE is the
single source of truth — local state just mirrors the latest snapshot.

### 2. Field names match the BE DTOs

The original FE used `purchasePrice`, `targetPrice`, `condition`, etc.
The BE expects `originalPurchasePrice`, `targetSellingPrice`,
`propertyCondition`, etc. The form labels stay the same; only the field
keys (and the JSON sent to the BE) changed.

### 3. Inspection groups → 4 BE booleans

The BE accepts only 4 group-level pass/fail flags
(`structurePassed`, `waterAndRoofPassed`, `electricityPassed`,
`generalConditionPassed`). The FE still asks the user about all 8 items;
each group is marked passed only if BOTH its items answered "passed".

### 4. Step 1 → Step 2 has a wait

In the original FE, a property went directly from Step 1 (inspection) to
Step 2 (details) when all items passed. **That's not how the BE works.**

Real flow:
- Step 1 sets status to `EXAMINED`
- Property disappears from all four cards
- Eventually the Payment team publishes `payment.propertybought.completed`
- BE sets status to `BOUGHT`
- Property now appears in Step 2

So expect properties to "vanish" briefly between Step 1 and Step 2 in
production. Click the refresh button (top right) to check for updates.

### 5. Staff identifier

The BE requires a "performedBy" field on every write
(`inspectedBy`, `registeredBy`, `settledBy`, `confirmedBy`). The patch
sends `STAFF_ID` from `.env` (default: `inventory-staff`). When auth is
added, replace this with the logged-in user.

### 6. Better error handling

- Clear error messages from the BE are surfaced in the snackbar
  (e.g., "propertyName must not be empty")
- Render free tier cold-start (~30-60s) is handled with a 60s axios timeout
  and a hint in the loading spinner
- Mid-request modal close is blocked to prevent partial submits

## Testing the full flow without other teams

Until the CEO and Payment teams start publishing events, you can seed
test data directly in Supabase. Open Supabase → SQL Editor → run:

```sql
-- 3 properties at status SURVEYED (to test Step 1)
INSERT INTO properties ("propertyId", "propertyName", "fullAddress", "propertyType", status, "surveyedAt")
VALUES
  ('PROP-MOCK-001', 'Detached House — Sukhumvit 77', '77/3 Sukhumvit Rd, Bangkok', 'Detached House', 'SURVEYED', NOW()),
  ('PROP-MOCK-002', 'Condo — Lat Phrao 101', '101 Lat Phrao Rd, Bangkok', 'Condo', 'SURVEYED', NOW()),
  ('PROP-MOCK-003', 'Townhouse — Ram Inthra', '45/2 Ram Inthra Rd, Bangkok', 'Townhouse', 'SURVEYED', NOW());

-- 1 property at BOUGHT (to test Step 2 directly)
INSERT INTO properties ("propertyId", "purchasePrice", "purchaseDate", status)
VALUES ('PROP-MOCK-101', 5000000, NOW(), 'BOUGHT');

-- 1 property at REGISTERED (to test Step 3)
INSERT INTO properties (
  "propertyId", "propertyName", "fullAddress", "propertyType",
  "originalPurchasePrice", "targetSellingPrice", "propertyCondition",
  "totalSquareFootage", "roomCount", "registeredBy", "registeredAt", status
) VALUES (
  'PROP-MOCK-201', 'Condo — Test Tower', '99 Test Rd, Bangkok', 'Condo',
  5000000, 6500000, 'Good', 150, 3, 'mock-staff', NOW(), 'REGISTERED'
);

-- 1 property at PRICE_SETTLED (to test Step 4)
INSERT INTO properties (
  "propertyId", "propertyName", "fullAddress", "propertyType",
  "originalPurchasePrice", "targetSellingPrice", "propertyCondition",
  "totalSquareFootage", "roomCount", "registeredBy", "registeredAt",
  "agreedPrice", currency, "settledBy", "settledAt", status
) VALUES (
  'PROP-MOCK-301', 'Townhouse — Test', '88 Test Rd, Bangkok', 'Townhouse',
  4000000, 5500000, 'Good', 200, 4, 'mock-staff', NOW(),
  5300000, 'THB', 'mock-staff', NOW(), 'PRICE_SETTLED'
);
```

Refresh the FE and you should see one property in each card.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Cards stay empty even with seeded data | `VITE_API_BASE_URL` not set, or dev server wasn't restarted after adding `.env` |
| Network errors in browser console | BE is sleeping (free tier) — wait 30-60s for cold start |
| 400 Bad Request on save | BE has stricter validation than FE — check the snackbar for the exact field error |
| 404 on action | Property was already advanced by another tab/user — click refresh |
| CORS errors | Shouldn't happen (BE has `app.enableCors()`) but if it does, check `main.ts` |

## Cleanup of mock data

When you're done testing:

```sql
DELETE FROM property_history WHERE "propertyId" LIKE 'PROP-MOCK-%';
DELETE FROM properties WHERE "propertyId" LIKE 'PROP-MOCK-%';
```
