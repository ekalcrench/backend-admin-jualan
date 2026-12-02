import { GetInventoryTransactionByPagesDto } from '../dto/get-inventory-transaction-by-pages.dto.js';

export type FindByPagesParams = GetInventoryTransactionByPagesDto & {
  organizationId: string;
};
