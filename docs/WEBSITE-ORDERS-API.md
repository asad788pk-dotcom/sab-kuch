# SAB KUCH: orders from your own website

A business on SAB KUCH can send orders from its own website. Each order appears in the SAB KUCH partner panel
next to app orders, and a SAB KUCH rider (or the shop's own rider) delivers it. Payment is cash on delivery.

You get the API key from the partner panel (**Website se jorein** > **Nayi key**) or from SAB KUCH support. It is shown once.
Keep it on your server and never put it in browser JavaScript.

Base URL: `https://<sab-kuch-server>/v1`

## No-code option

Every business has an order page, `GET /v1/w/<code>`. You can link to it, or show it inside your site:

```html
<iframe src="https://<sab-kuch-server>/v1/w/<code>" style="width:100%;height:900px;border:0"></iframe>
```

The partner panel shows the exact link and embed code.

## Your catalog

```
GET /v1/external/catalog
x-api-key: <key>
```

This returns `{ store, products: [{ id, name, category, variants: [{ variantId, label, price, inStock }] }] }`.

## Send an order

```
POST /v1/external/orders
x-api-key: <key>
content-type: application/json

{
  "externalRef": "WEB-1001",
  "customer": { "name": "Ali Raza", "phone": "03001234567" },
  "address": { "text": "House 12, Street 4, Gulgasht, Multan", "lat": 30.21, "lng": 71.47 },
  "items": [
    { "variantId": "<uuid from the catalog>", "quantity": 2 },
    { "name": "Gift wrap", "quantity": 1, "unitPrice": 50, "unitLabel": "piece" }
  ],
  "note": "Call before coming",
  "deliveryMode": "platform_rider"
}
```

- `externalRef` is optional. When it is set, sending the same order twice returns the first order with `duplicate: true`.
- Items are either a catalog `variantId`, whose price comes from SAB KUCH, or a free line with your own `name` and `unitPrice`.
- `lat` and `lng` are optional. Without them, the delivery fee is worked out from the shop's location.
- `deliveryMode` takes one of these values:
  - `store_rider`: the shop's own rider delivers;
  - `platform_rider`: a SAB KUCH rider delivers;
  - `self_pickup`: the customer collects from the shop.
- Answer `201`: `{ orderId, orderNumber, status, total }`. Errors come back as `400` with a `message`. A wrong or revoked key gives `401`.

## Order status

```
GET /v1/external/orders/<externalRef or orderNumber>
x-api-key: <key>
```

## Webhook (optional)

Set a webhook address on the key. When an order's status changes, SAB KUCH sends a POST to that address:

```json
{ "event": "order.status", "orderId": "...", "orderNumber": "MUL-...", "externalRef": "WEB-1001",
  "status": "delivered", "total": 1710, "at": "2026-12-13T12:00:00.000Z" }
```

Each webhook request carries these headers:

- `x-sabkuch-timestamp`: Unix seconds.
- `x-sabkuch-signature`: `sha256=<hex>`, where `<hex>` is `HMAC_SHA256(webhookSecret, timestamp + "." + rawBody)`.

Before you trust a request:

1. Check that the signature matches.
2. Check that the timestamp is within 5 minutes of now.

Answer with any 2xx code. If the request fails, SAB KUCH tries again every minute, up to 10 times. The webhook address must be public `https://`; addresses on private networks are refused.
