# WebSocket events (Socket.IO, namespace `/rt`)

Typed contract: `packages/shared/src/events.ts` (used by the API and the Next.js panels; the Dart client in
`packages/flutter_core` uses the same names).

Connect: `io(API_URL + '/rt', { auth: { token: accessToken } })`. Invalid token = disconnected.
On connect the server joins rooms from the JWT, so clients never choose their own rooms:

| Room | Who |
|---|---|
| `user:{userId}` | every client |
| `store:{storeId}` | vendor / pharmacist screens for each store in the JWT |
| `rider:{riderId}` | rider app |
| `order:{orderId}` | joined on `order.subscribe` after a DB check that the caller is the customer, store, rider or admin |
| `admin:city:{cityId}` | admin live ops |

## Server -> client

| Event | Room | Payload | When |
|---|---|---|---|
| `rx.status` | user | `{ requestId, status, extraction? }` | OCR started / done / failed, broadcast, expired |
| `rx.new_request` | store (one pharmacy at a time, nearest first; the next one only after it says no or its 1-min accept time runs out) | `{ requestId, distanceM, imageUrls, extraction, expiresAt }` | after OCR (or OCR failure) |
| `rx.request_closed` | store | `{ requestId, reason }` | accepted elsewhere / expired |
| `rx.quotation_received` | user | `{ requestId, quotationId, storeName, distanceM, total, etaMinutes, validUntil }` | pharmacist sent a quote |
| `rx.quotation_accepted` | store | `{ quotationId, orderId }` | customer chose this pharmacy |
| `order.new` | store | `{ orderId, orderNumber, flow, total, updated, packNow }` | order placed (COD) or paid (online). `packNow`: the customer took the pharmacy's own bill, so the order is already accepted and packing starts (no second accept) |
| `order.status` | order + user | `{ orderId, status, at, note? }` | every status change |
| `order.rider_location` | order | `{ orderId, lat, lng, heading?, at }` | rider GPS while assigned / picked up |
| `order.eta` | order | `{ orderId, etaMinutes }` | optional, from Maps Distance Matrix |
| `dispatch.offer` | rider | `{ offerId, orderId, storeName, storeLat, storeLng, dropLat, dropLng, distanceToStoreM, codAmount, riderFee, ttlSec }` | nearest rider, 30 s to answer |
| `dispatch.offer_revoked` | rider | `{ offerId, reason }` | timeout / taken / cancelled |
| `dispatch.no_rider` | store | `{ orderId }` | nobody accepted within 8 km: use own rider or retry |
| `stock.updated` | store | `{ variantId, stock, isAvailable }` | stock edit |
| `store.status` | store | `{ storeId, isOpen }` | open / close |
| `wallet.updated` | user | `{ walletId, balance }` | ledger post (contract defined, emit not wired yet) |
| `rider.cod_limit_reached` | rider | `{ cashInHand, limit }` | rider must deposit cash before new COD jobs |

## Client -> server

| Event | From | Payload | Ack |
|---|---|---|---|
| `rider.location` | rider | `{ lat, lng, heading?, speed?, orderId? }` every 3-5 s | none |
| `rider.online` | rider | `{ online }` | none |
| `dispatch.respond` | rider | `{ offerId, accept }` | `{ ok, error? }` |
| `order.subscribe` / `order.unsubscribe` | any party | `{ orderId }` | `{ ok }` |
| `rx.seen` | pharmacist | `{ requestId }` | none (sets `seen_at` for analytics) |

Mobile apps should also register an FCM token (`device_tokens`) so `dispatch.offer`, `rx.quotation_received` and
`order.status` still arrive as push notifications when the app is in the background.
