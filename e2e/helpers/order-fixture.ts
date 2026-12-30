import type { APIRequestContext } from '@playwright/test';
import type { OrderDetailResponse, ProfileOrderListResponse } from '../../src/entities/order';
import { expect } from './test-base';

export async function findOrderFixture(
  request: APIRequestContext,
  headers: Record<string, string>,
  method: 'online' | 'on_delivery',
  paymentStatus?: string,
): Promise<OrderDetailResponse> {
  let offset = 0;
  while (true) {
    const list = await request.get('/api/profile/orders', { headers, params: { limit: 100, offset } });
    expect(list.status()).toBe(200);
    const { items, total } = await list.json() as ProfileOrderListResponse;
    for (const candidate of items) {
      if (candidate.payment_method && candidate.payment_method !== method) continue;
      if (paymentStatus && candidate.payment_status && candidate.payment_status !== paymentStatus) continue;
      const detail = await request.get(`/api/orders/${candidate.id}`, { headers });
      expect(detail.status()).toBe(200);
      const order = await detail.json() as OrderDetailResponse;
      if (paymentStatus && order.payment_status !== paymentStatus) continue;
      if (Boolean(order.payment) === (method === 'online')) return order;
    }
    offset += items.length;
    if (!items.length || offset >= total) break;
  }
  throw new Error(`No local ${method}${paymentStatus ? " " + paymentStatus : ""} order found in ${offset} records`);
}
