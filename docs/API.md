# REST API (`/v1`)

Auth: `Authorization: Bearer <accessToken>` (JWT, 15 min) + rotating refresh token (60 days).
The JWT carries `role`, `storeIds`, `pharmacistStoreIds`, `riderId`, so permission checks need no DB lookup.
Validation errors return `400 { message: 'Validation failed', issues: [...] }`.

## Auth
| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/auth/otp/request` | public | `{ phone }` accepts 03xx / 92xx / +92xx; max 3 per 10 min |
| POST | `/auth/otp/verify` | public | `{ phone, code, deviceId? }` -> `{ accessToken, refreshToken, user }`; creates customer on first login |
| POST | `/auth/refresh` | public | `{ refreshToken }` rotates |

## Geo & verticals
| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/geo/resolve?lat&lng` | public | city + zone for a GPS point |
| GET | `/cities/:cityId/verticals` | public | home-screen tiles: only verticals ON in that city |
| GET | `/admin/cities/:cityId/verticals` | admin | all verticals with city state |
| PATCH | `/admin/cities/:cityId/verticals/:verticalId` | admin | `{ isActive, searchRadiusM?, commissionRate?, minOrderAmount? }` (audited) |
| GET | `/admin/cities/:cityId/zones` | admin | zones with GeoJSON boundary, area, fees, store/order counts |
| POST | `/admin/cities/:cityId/zones` | admin | `{ name, polygon: [[lng,lat],...], baseDeliveryFee?, perKmFee? }`; rejects self-crossing/tiny shapes (audited) |
| PATCH | `/admin/zones/:id` | admin | any of `{ name, polygon, baseDeliveryFee, perKmFee, isActive }` (audited) |
| GET | `/admin/cities/:cityId/zones/lookup?lat=&lng=` | admin | which active zone covers a point |
| GET | `/admin/audit?entityType=&action=&actor=&beforeId=&limit=` | admin | audit log newest first; page with `nextBeforeId` |

## Stores & catalog
| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/stores/nearby?lat&lng&vertical=grocery&radiusM=3000` | public | open + verified, sorted by distance |
| GET | `/stores/:id` | public | |
| PATCH | `/stores/:id/open` | vendor | `{ isOpen }` -> `store.status` |
| PATCH | `/stores/:id/verify` | admin | KYC approve, creates store wallet |
| GET | `/stores/:storeId/products?q&categoryId&page` | public | products with `variants[]` |
| POST | `/stores/:storeId/products` | vendor | product + 1-10 variants (`label, unitType, unitValue, price, discountPrice, stockQuantity`) |
| PATCH | `/variants/:variantId` | vendor | `{ price?, discountPrice?, stockDelta?, isAvailable? }` -> `stock.updated` |

## Cart & orders (Flow 2 + shared lifecycle)
| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/carts/:storeId` | customer | |
| PUT | `/carts/:storeId/items` | customer | `{ variantId, quantity }` (0 removes); Rx-only items refused |
| DELETE | `/carts/:storeId` | customer | |
| POST | `/orders/checkout` | customer | `{ storeId, addressText, lat, lng, paymentMethod, deliveryMode?, note? }`; 409 `OUT_OF_STOCK` |
| GET | `/orders/mine` | customer | includes `delivery_otp` once the order is out for delivery |
| GET | `/orders/:id` | party to order | OTP stripped for store/rider |
| POST | `/orders/:id/cancel` | customer | only before store accepts |
| GET | `/orders/store/:storeId?status=` | vendor | |
| POST | `/orders/:id/accept` \| `/reject` \| `/ready` | vendor | `ready` starts platform rider dispatch when mode = platform_rider |
| POST | `/orders/:id/assign-rider` | vendor | `{ riderId }` own store rider |
| POST | `/orders/:id/request-platform-rider` | vendor | switch to platform rider |
| POST | `/orders/:id/deliver` | vendor | `{ otp }` store-rider deliveries |

## Prescriptions (Flow 1)
| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/prescriptions` | customer | multipart: `images[]` (1-5, JPG/PNG/WebP, 8 MB) + `lat, lng, addressText, note?` |
| GET | `/prescriptions/:id` | customer | status, AI preview, all quotations side by side |
| POST | `/quotations/:id/accept` | customer | `{ paymentMethod }` -> order |
| GET | `/pharmacy/:storeId/rx-requests` | vendor | live inbox |
| GET | `/pharmacy/:storeId/rx-requests/:id` | vendor | images + AI draft + top-5 catalog matches per line |
| POST | `/pharmacy/:storeId/rx-requests/:id/quotation` | **pharmacist only** | `{ lines: VerifiedLine[], deliveryMode, etaMinutes?, note? }`; every AI line must be answered |
| POST | `/pharmacy/:storeId/rx-requests/:id/decline` | vendor | `{ reason }` |

## Riders
| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/rider/online` | rider | `{ online }` (socket `rider.online` preferred) |
| POST | `/rider/location` | rider | `{ points: [{ lat, lng, at?, orderId? }] }` (max 200) GPS queued while the socket was down; points older than 6 h dropped; newest is pushed to the order room |
| GET | `/rider/jobs` | rider | active deliveries |
| POST | `/rider/offers/:offerId/respond` | rider | `{ accept }` (socket `dispatch.respond` preferred) |
| POST | `/rider/orders/:id/picked-up` | rider | |
| POST | `/rider/orders/:id/deliver` | rider | `{ otp }` 4 digits, locked after 5 wrong tries |
| GET | `/stores/:storeId/riders` | vendor | own riders |

## Wallet, COD, payouts
| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/stores/:storeId/wallet` | vendor | balance + ledger statement |
| GET | `/rider/wallet` | rider | earnings, `cash_in_hand`, `cod_limit` |
| POST | `/rider/cod-deposits` | rider | `{ amount, method, referenceNo?, proofUrl? }` |
| GET | `/admin/cod/riders` | admin | cash-in-hand board |
| POST | `/admin/cod-deposits/:id/verify` | admin | posts ledger, reduces cash in hand (FIFO settles collections) |
| GET | `/admin/payouts?periodStart=YYYY-MM-DD` | admin | weekly sheet (drafted Mondays 06:00 PKT) |
| POST | `/admin/payouts/:id/approve` \| `/paid` | admin | `paid` takes `{ transferRef }` and posts the ledger |

## Payments
| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/payments/orders/:orderId/initiate` | customer | returns gateway payload for the app |
| POST | `/payments/callback/:gateway` | gateway | signature-verified, idempotent; moves order `pending_payment -> placed` |
