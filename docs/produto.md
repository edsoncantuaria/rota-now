# Product

## Who it is for

Logistics and distribution companies running a fleet across hubs and depots, where a dispatcher
plans loads and manifests from a computer and drivers work from their phones. The demo data is a
fictional company, "Rota Horizonte Logística e Distribuição", in a fictional city.

## Journey

1. The owner creates an account; the business starts with the sample pickup stores.
2. They invite drivers; each one enrols on the phone with the code and gives consent.
3. A new order is typed in. The system shows the customer's 4-digit delivery code once.
4. Dispatch assigns the closest available driver.
5. The driver confirms pickup at the hub, drives along the route (positions appear live) and confirms delivery with the code and a real photo.
6. The receipt is in the history, printable and exportable.

## Getting data in and out

- In: orders are typed in the Command Center or imported from CSV or JSON, with a per-row report.
- Out: orders as CSV or JSON, history as CSV and a full account export.

## Not in the product

- No route optimisation: the planned route is the simple L-shaped line between pickup and drop-off,
  and ETA uses a fixed speed per vehicle.
- One dispatcher user per business; there are no roles.
- No messaging with the customer. Calls use the phone's dialer.
- No delivery windows: the promise is 30 minutes from creation, so there is no rescheduling.
- Tiles, geocoding, e-mail and the payment providers depend on what each deployment configures by
  environment; without them the feature fails visibly instead of pretending to work.
