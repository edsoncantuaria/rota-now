/* Enrols the demo courier in the web app and gives them an order, for screenshots. */
import { BASE_URL, DEMO } from './server.mjs';

const INVITE = 'ROTA2026';

export async function enrolWithOrder(page, dispatcher) {
  await dispatcher.request.post(`${BASE_URL}/api/auth/login`, { data: DEMO });
  await page.goto(`${BASE_URL}/app.html`);
  await page.fill('#invite', INVITE);
  await page.check('#consent');
  await page.click('#start');
  await page.waitForSelector('#refresh');
  const queue = await (await dispatcher.request.get(`${BASE_URL}/api/orders`)).json();
  const order = queue.orders.find((o) => o.label === 'R-2044');
  const rui = queue.couriers.find((c) => c.name === 'Rui Camargo');
  await dispatcher.request.post(`${BASE_URL}/api/orders/${order.id}/assign`, {
    data: { courierId: rui.id, expectedCourierId: null },
  });
  await page.click('#refresh');
  await page.waitForSelector('#picked');
}
