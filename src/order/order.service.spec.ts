import { jest } from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  CostingStatus,
  OrderStatus,
  Prisma,
} from '../../prisma/generated/prisma/client.js';
import { OrderType } from '../../prisma/generated/prisma/enums.js';
import type { UserRequestHeader } from '../common/types/user-request-header.types.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { SalesTrendGroupBy } from './dto/get-sales-trend.dto.js';
import { UpdateOrderDto } from './dto/update-order.dto.js';
import {
  InsufficientManualProductStockError,
  InsufficientOrderInventoryError,
  OrderInventoryReferenceError,
  OrderRepository,
} from './order.repository.js';
import { OrderService } from './order.service.js';
import { OrderModifierValidationError } from '../product-modifier/errors/order-modifier-validation.error.js';
import type { OrderWithDetails } from './types/order-with-details.types.js';

const organizationId = '11111111-1111-4111-8111-111111111111';
const productId = '22222222-2222-4222-8222-222222222222';
const orderItemId = '33333333-3333-4333-8333-333333333333';
const modifierId = '44444444-4444-4444-8444-444444444444';
const modifierTwoId = '55555555-5555-4555-8555-555555555555';
const groupId = '66666666-6666-4666-8666-666666666666';
const inventoryItemId = '99999999-9999-4999-8999-999999999999';
const referenceId = '77777777-7777-4777-8777-777777777777';
const createdAt = new Date('2026-11-21T00:00:00.000Z');

const user = {
  sub: 'user-id',
  name: 'Kasir',
  roles: [],
  organizationId,
  organization_roles: [],
  jwt_id: 'jwt-id',
} satisfies UserRequestHeader;

const buildModifier = (
  id: string,
  optionName: string,
  unitPrice: number,
  sortOrder: number,
  inventory?: { inventoryItemId: string; inventoryQuantity: number },
) => ({
  id,
  orderItemId,
  modifierGroupId: groupId,
  modifierOptionId: optionName === 'Ayam Suwir' ? modifierId : modifierTwoId,
  groupName: 'Extra Isian',
  optionName,
  unitPrice: new Prisma.Decimal(unitPrice),
  inventoryItemId: inventory?.inventoryItemId ?? null,
  inventoryQuantity:
    inventory?.inventoryQuantity !== undefined
      ? new Prisma.Decimal(inventory.inventoryQuantity)
      : null,
  sortOrder,
  createdAt,
});

const buildOrder = (): OrderWithDetails => ({
  id: 'order-id',
  organizationId,
  cashierId: 'user-id',
  customerId: null,
  orderNumber: 'INV-001',
  totalAmount: new Prisma.Decimal(55000),
  totalQuantity: 2,
  status: OrderStatus.UNPAID,
  type: OrderType.TAKEAWAY,
  referenceId,
  createdAt,
  updatedAt: createdAt,
  cashier: { name: 'Kasir' },
  takeawayOrder: {
    id: referenceId,
    name: 'Budi',
    phone: null,
    pickUpTime: createdAt,
    createdAt,
    updatedAt: createdAt,
  },
  deliveryOrder: null,
  dineInOrder: null,
  items: [
    {
      id: orderItemId,
      orderId: 'order-id',
      productId,
      quantity: 2,
      unitPrice: new Prisma.Decimal(20000),
      unitCost: new Prisma.Decimal(0),
      costingStatus: CostingStatus.UNKNOWN,
      product: { id: productId, name: 'Soto Padang Ayam' },
      modifiers: [
        buildModifier(modifierId, 'Ayam Suwir', 2500, 0),
        buildModifier(modifierTwoId, 'Daging Kering', 5000, 1),
      ],
    },
  ],
});

const buildOrderWithoutModifiers = (): OrderWithDetails => {
  const order = buildOrder();
  order.totalAmount = new Prisma.Decimal(40000);
  order.items = [
    {
      ...order.items[0],
      unitPrice: new Prisma.Decimal(20000),
      modifiers: [],
    },
  ];

  return order;
};

type MockRepository = {
  [Key in keyof OrderRepository]: ReturnType<typeof jest.fn>;
};

const createRepository = (): MockRepository => ({
  findProductsByIds: jest.fn(),
  findUserById: jest.fn(),
  create: jest.fn(),
  findById: jest.fn(),
  findOrderType: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  markPaid: jest.fn(),
  findByPages: jest.fn(),
  getOverview: jest.fn(),
  getOverviewItems: jest.fn(),
  getOverviewWithoutDateRange: jest.fn(),
  getOverviewWithDateRange: jest.fn(),
  getSalesTrend: jest.fn(),
  getTopProducts: jest.fn(),
  getRecentOrders: jest.fn(),
});

const createDto = (): CreateOrderDto => ({
  type: OrderType.TAKEAWAY,
  orderNumber: 'INV-001',
  takeawayOrder: { name: 'Budi' },
  orderItems: [
    {
      productId,
      quantity: 2,
      modifierOptionIds: [modifierId, modifierTwoId],
    },
  ],
});

describe('OrderService modifier integration', () => {
  let repository: MockRepository;
  let service: OrderService;

  beforeEach(() => {
    repository = createRepository();
    service = new OrderService(repository as unknown as OrderRepository);
  });

  it('passes modifier option ids to the transaction and returns snapshot totals', async () => {
    repository.findProductsByIds.mockResolvedValue([
      { id: productId, sellingPrice: new Prisma.Decimal(20000) },
    ]);
    repository.create.mockResolvedValue(buildOrder());

    const dto = createDto();
    const result = await service.create(dto, user);

    expect(repository.create).toHaveBeenCalledWith(
      organizationId,
      'INV-001',
      'user-id',
      undefined,
      OrderType.TAKEAWAY,
      {
        deliveryOrder: undefined,
        takeawayOrder: { name: 'Budi' },
        dineInOrder: undefined,
      },
      dto.orderItems,
    );
    expect(result.totalAmount).toBe(55000);
    expect(result.orderItems[0]).toMatchObject({
      unitPrice: 20000,
      modifierTotal: 7500,
      unitTotal: 27500,
      subtotal: 55000,
    });
    expect(
      result.orderItems[0].modifiers.map((item) => item.optionName),
    ).toEqual(['Ayam Suwir', 'Daging Kering']);
  });

  it('keeps existing order behavior for a modifier-free product', async () => {
    repository.findProductsByIds.mockResolvedValue([
      { id: productId, sellingPrice: new Prisma.Decimal(20000) },
    ]);
    repository.create.mockResolvedValue(buildOrderWithoutModifiers());

    const result = await service.create(
      {
        ...createDto(),
        orderItems: [{ productId, quantity: 2 }],
      },
      user,
    );

    expect(result.orderItems[0]).toMatchObject({
      unitPrice: 20000,
      unitCost: null,
      costingStatus: CostingStatus.UNKNOWN,
      modifierTotal: 0,
      unitTotal: 20000,
      subtotal: 40000,
    });
    expect(result.orderItems[0].modifiers).toEqual([]);
  });

  it('maps modifier selection errors to 400', async () => {
    repository.findProductsByIds.mockResolvedValue([
      { id: productId, sellingPrice: new Prisma.Decimal(20000) },
    ]);
    repository.create.mockRejectedValue(
      new OrderModifierValidationError(
        'selection-min',
        'Modifier group "Tingkat Kematangan" requires at least 1 selection(s)',
      ),
    );

    await expect(service.create(createDto(), user)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('maps a missing modifier product to 404', async () => {
    repository.findProductsByIds.mockResolvedValue([
      { id: productId, sellingPrice: new Prisma.Decimal(20000) },
    ]);
    repository.create.mockRejectedValue(
      new OrderModifierValidationError(
        'product-not-found',
        'One or more products were not found in this organization',
      ),
    );

    await expect(service.create(createDto(), user)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('maps an inactive product to 400', async () => {
    repository.findProductsByIds.mockResolvedValue([
      { id: productId, sellingPrice: new Prisma.Decimal(20000) },
    ]);
    repository.create.mockRejectedValue(
      new OrderModifierValidationError(
        'product-inactive',
        'Product "Soto Padang Ayam" is inactive and cannot be ordered',
      ),
    );

    await expect(service.create(createDto(), user)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('returns historical snapshots rather than current product modifier data', async () => {
    const historicalOrder = buildOrder();
    historicalOrder.items[0].product.name = 'Soto Padang Ayam (nama baru)';
    historicalOrder.items[0].modifiers[0].groupName = 'Extra Isian Lama';
    historicalOrder.items[0].modifiers[0].optionName = 'Ayam Suwir Lama';
    historicalOrder.items[0].modifiers[0].unitPrice = new Prisma.Decimal(2000);
    repository.findById.mockResolvedValue(historicalOrder);

    const result = await service.findById('order-id', user);

    expect(result.orderItems[0].product.name).toBe(
      'Soto Padang Ayam (nama baru)',
    );
    expect(result.orderItems[0].modifiers[0]).toMatchObject({
      groupName: 'Extra Isian Lama',
      optionName: 'Ayam Suwir Lama',
      unitPrice: 2000,
    });
    expect(result.orderItems[0].modifierTotal).toBe(7000);
    expect(result.orderItems[0].unitTotal).toBe(27000);
    expect(result.orderItems[0].subtotal).toBe(54000);
  });

  it('returns the inventory snapshot stored on each order modifier', async () => {
    const order = buildOrder();
    order.items[0].modifiers[0] = buildModifier(
      modifierId,
      'Ayam Suwir',
      2500,
      0,
      { inventoryItemId, inventoryQuantity: 30 },
    );
    repository.findById.mockResolvedValue(order);

    const result = await service.findById('order-id', user);

    expect(result.orderItems[0].modifiers[0]).toMatchObject({
      inventoryItemId,
      inventoryQuantity: 30,
    });
    expect(result.orderItems[0].modifiers[1]).toMatchObject({
      inventoryItemId: null,
      inventoryQuantity: null,
    });
  });

  it('maps insufficient inventory during finalization to 409', async () => {
    repository.markPaid.mockRejectedValue(
      new InsufficientOrderInventoryError('Kuah Soto'),
    );

    await expect(service.markPaid('order-id', user)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('maps insufficient manual product stock during creation to 409', async () => {
    repository.findProductsByIds.mockResolvedValue([
      { id: productId, sellingPrice: new Prisma.Decimal(20000) },
    ]);
    repository.create.mockRejectedValue(
      new InsufficientManualProductStockError('Soto Padang Ayam'),
    );

    await expect(service.create(createDto(), user)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('maps a missing inventory reference during finalization to 409', async () => {
    repository.markPaid.mockRejectedValue(new OrderInventoryReferenceError());

    await expect(service.markPaid('order-id', user)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('rejects finalizing an already paid order without deducting again', async () => {
    repository.markPaid.mockResolvedValue('already-paid');

    await expect(service.markPaid('order-id', user)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('passes modifier selections through existing item updates', async () => {
    repository.findOrderType.mockResolvedValue({
      status: OrderStatus.UNPAID,
      type: OrderType.TAKEAWAY,
    });
    repository.update.mockResolvedValue(buildOrder());

    const dto: UpdateOrderDto = {
      orderItems: [{ id: orderItemId, modifierOptionIds: [modifierId] }],
    };

    await service.update('order-id', dto, user);

    expect(repository.update).toHaveBeenCalledWith(
      'order-id',
      organizationId,
      {},
      [
        {
          id: orderItemId,
          modifierOptionIds: [modifierId],
          itemData: {},
        },
      ],
      undefined,
      {
        deliveryOrder: undefined,
        takeawayOrder: undefined,
        dineInOrder: undefined,
      },
    );
  });
});

describe('OrderService dashboard analytics', () => {
  let repository: MockRepository;
  let service: OrderService;

  beforeEach(() => {
    repository = createRepository();
    service = new OrderService(repository as unknown as OrderRepository);
  });

  it('returns zero for overview gross profit fields when costing or totals are unavailable', async () => {
    repository.getOverviewWithoutDateRange.mockResolvedValue([
      {
        _sum: {
          totalAmount: null,
          totalQuantity: null,
        },
      },
      null,
    ]);

    await expect(service.getOverview({}, user)).resolves.toEqual({
      totalAmount: 0,
      totalQuantity: 0,
      totalGrossProfit: 0,
      prevTotalAmount: 0,
      prevTotalQuantity: 0,
      prevTotalGrossProfit: 0,
    });

    repository.getOverviewWithDateRange.mockResolvedValue([
      { _sum: { totalAmount: null, totalQuantity: null } },
      { _sum: { totalAmount: null, totalQuantity: null } },
      null,
      null,
    ]);

    await expect(
      service.getOverview(
        {
          startDate: new Date('2026-12-01T00:00:00.000Z'),
          endDate: new Date('2026-12-03T00:00:00.000Z'),
        },
        user,
      ),
    ).resolves.toEqual({
      totalAmount: 0,
      totalQuantity: 0,
      totalGrossProfit: 0,
      prevTotalAmount: 0,
      prevTotalQuantity: 0,
      prevTotalGrossProfit: 0,
    });
  });

  it('returns daily sales trend with zero-filled missing buckets and null grossProfit on incomplete costing', async () => {
    repository.getSalesTrend.mockResolvedValue([
      {
        createdAt: new Date('2026-12-01T08:00:00.000Z'),
        totalAmount: new Prisma.Decimal(150000),
        items: [
          {
            quantity: 2,
            unitCost: new Prisma.Decimal(30000),
            costingStatus: CostingStatus.CALCULATED,
          },
        ],
      },
      {
        createdAt: new Date('2026-12-03T10:00:00.000Z'),
        totalAmount: new Prisma.Decimal(100000),
        items: [
          {
            quantity: 1,
            unitCost: new Prisma.Decimal(0),
            costingStatus: CostingStatus.UNKNOWN,
          },
        ],
      },
    ]);

    const result = await service.getSalesTrend(
      {
        startDate: new Date('2026-12-01T00:00:00.000Z'),
        endDate: new Date('2026-12-03T00:00:00.000Z'),
        groupBy: SalesTrendGroupBy.DAY,
      },
      user,
    );

    expect(repository.getSalesTrend).toHaveBeenCalledWith(
      organizationId,
      new Date('2026-12-01T00:00:00.000Z'),
      new Date('2026-12-03T00:00:00.000Z'),
    );
    expect(result).toEqual({
      data: [
        { date: '2026-12-01', revenue: 150000, grossProfit: 90000 },
        { date: '2026-12-02', revenue: 0, grossProfit: 0 },
        { date: '2026-12-03', revenue: 100000, grossProfit: null },
      ],
    });
  });

  it('groups sales trend by week and month', async () => {
    repository.getSalesTrend.mockResolvedValue([
      {
        createdAt: new Date('2026-12-02T12:00:00.000Z'),
        totalAmount: new Prisma.Decimal(200000),
        items: [
          {
            quantity: 2,
            unitCost: new Prisma.Decimal(50000),
            costingStatus: CostingStatus.CALCULATED,
          },
        ],
      },
    ]);

    const weekly = await service.getSalesTrend(
      {
        startDate: new Date('2026-12-01T00:00:00.000Z'),
        endDate: new Date('2026-12-10T00:00:00.000Z'),
        groupBy: SalesTrendGroupBy.WEEK,
      },
      user,
    );

    expect(weekly.data).toEqual([
      { date: '2026-11-30', revenue: 200000, grossProfit: 100000 },
      { date: '2026-12-07', revenue: 0, grossProfit: 0 },
    ]);

    const monthly = await service.getSalesTrend(
      {
        startDate: new Date('2026-11-15T00:00:00.000Z'),
        endDate: new Date('2026-12-15T00:00:00.000Z'),
        groupBy: SalesTrendGroupBy.MONTH,
      },
      user,
    );

    expect(monthly.data).toEqual([
      { date: '2026-11-01', revenue: 0, grossProfit: 0 },
      { date: '2026-12-01', revenue: 200000, grossProfit: 100000 },
    ]);
  });

  it('rejects invalid date ranges for sales trend', async () => {
    await expect(
      service.getSalesTrend(
        {
          startDate: new Date('2026-12-05T00:00:00.000Z'),
          endDate: new Date('2026-12-01T00:00:00.000Z'),
          groupBy: SalesTrendGroupBy.DAY,
        },
        user,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.getSalesTrend(
        {
          startDate: new Date('2026-12-01T00:00:00.000Z'),
          groupBy: SalesTrendGroupBy.DAY,
        },
        user,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('requires organizationId for dashboard endpoints', async () => {
    const userWithoutOrg = { ...user, organizationId: '' };

    await expect(
      service.getRecentOrders({ limit: 5 }, userWithoutOrg),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('aggregates top selling products with modifier revenue and costing status', async () => {
    repository.getTopProducts.mockResolvedValue([
      {
        productId: 'prod-1',
        quantity: 2,
        unitPrice: new Prisma.Decimal(20000),
        unitCost: new Prisma.Decimal(10000),
        costingStatus: CostingStatus.CALCULATED,
        product: { name: 'Soto Padang' },
        modifiers: [{ unitPrice: new Prisma.Decimal(5000) }],
      },
      {
        productId: 'prod-1',
        quantity: 3,
        unitPrice: new Prisma.Decimal(20000),
        unitCost: new Prisma.Decimal(10000),
        costingStatus: CostingStatus.CALCULATED,
        product: { name: 'Soto Padang' },
        modifiers: [],
      },
      {
        productId: 'prod-2',
        quantity: 1,
        unitPrice: new Prisma.Decimal(15000),
        unitCost: new Prisma.Decimal(0),
        costingStatus: CostingStatus.UNKNOWN,
        product: { name: 'Es Teh' },
        modifiers: [],
      },
    ]);

    const result = await service.getTopProducts(
      {
        startDate: new Date('2026-12-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        limit: 5,
      },
      user,
    );

    expect(result).toEqual({
      data: [
        {
          productId: 'prod-1',
          productName: 'Soto Padang',
          totalQuantity: 5,
          totalRevenue: 110000,
          totalGrossProfit: 60000,
        },
        {
          productId: 'prod-2',
          productName: 'Es Teh',
          totalQuantity: 1,
          totalRevenue: 15000,
          totalGrossProfit: null,
        },
      ],
    });
  });

  it('returns empty top products and recent orders for empty datasets', async () => {
    repository.getTopProducts.mockResolvedValue([]);
    repository.getRecentOrders.mockResolvedValue([]);

    await expect(service.getTopProducts({ limit: 5 }, user)).resolves.toEqual({
      data: [],
    });
    await expect(service.getRecentOrders({ limit: 5 }, user)).resolves.toEqual({
      data: [],
    });
  });

  it('returns recent orders formatted with numeric totalAmount', async () => {
    repository.getRecentOrders.mockResolvedValue([
      {
        id: 'order-1',
        orderNumber: 'INV-100',
        type: OrderType.TAKEAWAY,
        customerName: 'Budi',
        totalAmount: new Prisma.Decimal(55000),
        status: OrderStatus.PAID,
        createdAt,
      },
    ]);

    const result = await service.getRecentOrders({ limit: 5 }, user);

    expect(repository.getRecentOrders).toHaveBeenCalledWith(organizationId, 5);
    expect(result).toEqual({
      data: [
        {
          id: 'order-1',
          orderNumber: 'INV-100',
          type: OrderType.TAKEAWAY,
          customerName: 'Budi',
          totalAmount: 55000,
          status: OrderStatus.PAID,
          createdAt,
        },
      ],
    });
  });
});
