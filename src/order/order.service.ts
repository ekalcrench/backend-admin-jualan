import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CostingStatus,
  OrderStatus,
  Prisma,
} from '../../prisma/generated/prisma/client.js';
import { OrderType } from '../../prisma/generated/prisma/enums.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { GetOrderByPagesDto } from './dto/get-order-by-pages.dto.js';
import { UpdateOrderItemDto } from './dto/update-order-item.dto.js';
import { UpdateOrderDto } from './dto/update-order.dto.js';
import {
  InsufficientManualProductStockError,
  InsufficientOrderInventoryError,
  InvalidManualProductCostError,
  InvalidManualProductStockError,
  OrderInventoryReferenceError,
  OrderRepository,
} from './order.repository.js';
import { OrderItemChange } from './types/order-item-change.type.js';
import { ProductByIdRecord } from './types/product-by-id-record-types.js';
import { OrderRecord } from './types/order-record.types.js';
import { OrderResponseDto } from './dto/order-response.dto.js';
import { GetOrderOverviewDto } from './dto/get-order-overview.dto.js';
import { GetSalesTrendDto } from './dto/get-sales-trend.dto.js';
import { SalesTrendResponseDto } from './dto/sales-trend-response.dto.js';
import { GetTopProductsDto } from './dto/get-top-products.dto.js';
import { TopProductItemResponseDto } from './dto/top-products-response.dto.js';
import { GetRecentOrdersDto } from './dto/get-recent-orders.dto.js';
import { RecentOrderItemResponseDto } from './dto/recent-orders-response.dto.js';
import { sumModifierPrices } from './order-totals.helper.js';
import { UserRequestHeader } from '../common/types/user-request-header.types.js';
import { CreateDeliveryOrderDto } from './dto/create-delivery-order.dto.js';
import { UpdateDeliveryOrderDto } from './dto/update-delivery-order.dto.js';
import { CreateTakeawayOrderDto } from './dto/create-takeaway-order.dto.js';
import { CreateDineInOrderDto } from './dto/create-dine-in-order.dto.js';
import { UpdateDineInOrderDto } from './dto/update-dine-in-order.dto.js';
import { UpdateTakeawayOrderDto } from './dto/update-takeaway-order.dto.js';
import { OrderModifierValidationError } from '../product-modifier/errors/order-modifier-validation.error.js';
import { SalesTrendTypeEnum } from './enum/sales-trend-type.enum.js';

@Injectable()
export class OrderService {
  constructor(private readonly orderRepository: OrderRepository) {}

  async getOverview(dto: GetOrderOverviewDto, userHeader: UserRequestHeader) {
    if (
      dto.startDate &&
      dto.endDate &&
      dto.startDate.getTime() > dto.endDate.getTime()
    ) {
      throw new BadRequestException(
        'startDate must be before or equal to endDate',
      );
    }
    if (Boolean(dto.startDate) !== Boolean(dto.endDate)) {
      throw new BadRequestException(
        'startDate and endDate must be sent together',
      );
    }

    if (!dto.startDate || !dto.endDate) {
      const [orders, totalUnitCost] =
        await this.orderRepository.getOverviewWithoutDateRange(
          this.requireOrganizationId(userHeader),
        );
      const totalAmount = orders._sum.totalAmount ?? new Prisma.Decimal(0);
      return {
        totalOrder: orders._count._all,
        totalAmount: totalAmount.toNumber(),
        totalQuantity: orders._sum.totalQuantity ?? 0,
        totalGrossProfit:
          totalUnitCost == null
            ? 0
            : totalAmount.minus(totalUnitCost).toNumber(),
        prevTotalOrder: 0,
        prevTotalAmount: 0,
        prevTotalQuantity: 0,
        prevTotalGrossProfit: 0,
      };
    }

    const [orders, previousOrders, totalUnitCost, previousTotalUnitCost] =
      await this.orderRepository.getOverviewWithDateRange(
        this.requireOrganizationId(userHeader),
        dto.startDate,
        dto.endDate,
      );

    const totalAmount = orders._sum.totalAmount ?? new Prisma.Decimal(0);
    const previousAmount =
      previousOrders._sum.totalAmount ?? new Prisma.Decimal(0);

    return {
      totalOrder: orders._count._all,
      totalAmount: totalAmount.toNumber(),
      totalQuantity: orders._sum.totalQuantity ?? 0,
      totalGrossProfit: totalAmount.minus(totalUnitCost).toNumber(),
      prevTotalOrder: previousOrders._count._all,
      prevTotalAmount: previousAmount.toNumber(),
      prevTotalQuantity: previousOrders._sum.totalQuantity ?? 0,
      prevTotalGrossProfit: previousAmount
        .minus(previousTotalUnitCost)
        .toNumber(),
    };
  }

  async getOverviewItems(
    dto: GetOrderOverviewDto,
    userHeader: UserRequestHeader,
  ) {
    if (
      dto.startDate &&
      dto.endDate &&
      dto.startDate.getTime() > dto.endDate.getTime()
    ) {
      throw new BadRequestException(
        'startDate must be before or equal to endDate',
      );
    }

    const items = await this.orderRepository.getOverviewItems(
      this.requireOrganizationId(userHeader),
      dto.startDate,
      dto.endDate,
    );

    if (!items.length) {
      return {
        mostSellItemsAmount: 0,
        mostSellItemsName: '',
        mostSellItemsLatestSold: '',
        leastSellItemsAmount: 0,
        leastSellItemsName: '',
        leastSellItemsLatestSold: '',
      };
    }

    const soldByProduct = new Map<
      string,
      { name: string; amount: number; latestSold: Date }
    >();
    for (const item of items) {
      const current = soldByProduct.get(item.productId);
      const latestSold =
        current && current.latestSold > item.order.createdAt
          ? current.latestSold
          : item.order.createdAt;
      soldByProduct.set(item.productId, {
        name: item.product.name,
        amount: (current?.amount ?? 0) + item.quantity,
        latestSold,
      });
    }

    const soldItems = [...soldByProduct.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    const highestAmount = Math.max(...soldItems.map((item) => item.amount));
    const lowestAmount = Math.min(...soldItems.map((item) => item.amount));
    const mostSold = soldItems.find((item) => item.amount === highestAmount)!;
    const leastSold = soldItems.find((item) => item.amount === lowestAmount)!;

    return {
      mostSellItemsAmount: mostSold.amount,
      mostSellItemsName: mostSold.name,
      mostSellItemsLatestSold: mostSold.latestSold.toISOString(),
      leastSellItemsAmount: leastSold.amount,
      leastSellItemsName: leastSold.name,
      leastSellItemsLatestSold: leastSold.latestSold.toISOString(),
    };
  }

  async getSalesTrend(
    dto: GetSalesTrendDto,
    userHeader: UserRequestHeader,
  ): Promise<SalesTrendResponseDto> {
    if (
      dto.startDate &&
      dto.endDate &&
      dto.startDate.getTime() > dto.endDate.getTime()
    ) {
      throw new BadRequestException(
        'startDate must be before or equal to endDate',
      );
    }
    if (Boolean(dto.startDate) !== Boolean(dto.endDate)) {
      throw new BadRequestException(
        'startDate and endDate must be sent together',
      );
    }

    const organizationId = this.requireOrganizationId(userHeader);
    const { startDate, endDate } = this.resolveSalesTrendRange(
      dto.startDate,
      dto.endDate,
    );
    const interval = this.getSalesTrendInterval(startDate, endDate);

    const orders = await this.orderRepository.getSalesTrend(
      organizationId,
      startDate,
      endDate,
    );

    const buckets = new Map<
      string,
      {
        revenue: Prisma.Decimal;
        cost: Prisma.Decimal;
      }
    >();

    const firstBucketDate = startDate ?? orders[0]?.createdAt ?? endDate;
    let cursor = this.getBucketStart(firstBucketDate, interval);
    const lastBucketDate =
      interval === SalesTrendTypeEnum.HOUR
        ? new Date(
            Date.UTC(
              endDate.getUTCFullYear(),
              endDate.getUTCMonth(),
              endDate.getUTCDate(),
              23,
            ),
          )
        : endDate;
    const lastBucket = this.getBucketStart(lastBucketDate, interval);
    while (cursor.getTime() <= lastBucket.getTime()) {
      buckets.set(this.formatBucketDate(cursor, interval), {
        revenue: new Prisma.Decimal(0),
        cost: new Prisma.Decimal(0),
      });
      cursor = this.advanceBucket(cursor, interval);
    }

    for (const order of orders) {
      const bucketKey = this.formatBucketDate(
        this.getBucketStart(order.createdAt, interval),
        interval,
      );
      const bucket = buckets.get(bucketKey);
      if (!bucket) {
        continue;
      }

      bucket.revenue = bucket.revenue.plus(order.totalAmount);
      for (const item of order.items) {
        if (item.costingStatus !== CostingStatus.UNKNOWN) {
          bucket.cost = bucket.cost.plus(item.unitCost.mul(item.quantity));
        }
      }
    }

    return {
      type: interval,
      items: [...buckets.entries()].map(([date, bucket]) => ({
        date,
        revenue: bucket.revenue.toNumber(),
        grossProfit: bucket.revenue.minus(bucket.cost).toNumber(),
      })),
    };
  }

  async getTopProducts(
    dto: GetTopProductsDto,
    userHeader: UserRequestHeader,
  ): Promise<TopProductItemResponseDto[]> {
    if (
      dto.startDate &&
      dto.endDate &&
      dto.startDate.getTime() > dto.endDate.getTime()
    ) {
      throw new BadRequestException(
        'startDate must be before or equal to endDate',
      );
    }

    const items = await this.orderRepository.getTopProducts(
      this.requireOrganizationId(userHeader),
      dto.startDate,
      dto.endDate,
    );

    const byProduct = new Map<
      string,
      {
        productId: string;
        productName: string;
        totalQuantity: number;
        totalRevenue: Prisma.Decimal;
        totalCost: Prisma.Decimal;
        hasUnknownCosting: boolean;
      }
    >();

    for (const item of items) {
      const unitTotal = item.unitPrice.plus(sumModifierPrices(item.modifiers));
      const itemRevenue = unitTotal.mul(item.quantity);
      const current = byProduct.get(item.productId) ?? {
        productId: item.productId,
        productName: item.product.name,
        totalQuantity: 0,
        totalRevenue: new Prisma.Decimal(0),
        totalCost: new Prisma.Decimal(0),
        hasUnknownCosting: false,
      };

      current.totalQuantity += item.quantity;
      current.totalRevenue = current.totalRevenue.plus(itemRevenue);
      if (item.costingStatus === CostingStatus.UNKNOWN) {
        current.hasUnknownCosting = true;
      } else if (!current.hasUnknownCosting) {
        current.totalCost = current.totalCost.plus(
          item.unitCost.mul(item.quantity),
        );
      }

      byProduct.set(item.productId, current);
    }

    const limit = dto.limit ?? 5;
    const sorted = [...byProduct.values()]
      .sort((a, b) => {
        if (b.totalQuantity !== a.totalQuantity) {
          return b.totalQuantity - a.totalQuantity;
        }
        const revenueDiff = b.totalRevenue.comparedTo(a.totalRevenue);
        if (revenueDiff !== 0) {
          return revenueDiff;
        }
        return a.productName.localeCompare(b.productName);
      })
      .slice(0, limit);

    return sorted.map((product) => ({
      productId: product.productId,
      productName: product.productName,
      totalQuantity: product.totalQuantity,
      totalRevenue: product.totalRevenue.toNumber(),
      totalGrossProfit: product.hasUnknownCosting
        ? null
        : product.totalRevenue.minus(product.totalCost).toNumber(),
    }));
  }

  async getRecentOrders(
    dto: GetRecentOrdersDto,
    userHeader: UserRequestHeader,
  ): Promise<RecentOrderItemResponseDto[]> {
    const orders = await this.orderRepository.getRecentOrders(
      this.requireOrganizationId(userHeader),
      dto.limit ?? 5,
    );

    return orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      totalAmount: order.totalAmount.toNumber(),
      status: order.status,
      createdAt: order.createdAt,
    }));
  }

  async findByPages(dto: GetOrderByPagesDto, userHeader: UserRequestHeader) {
    if (
      dto.startDate &&
      dto.endDate &&
      dto.startDate.getTime() > dto.endDate.getTime()
    ) {
      throw new BadRequestException(
        'startDate must be before or equal to endDate',
      );
    }

    const organizationId = this.requireOrganizationId(userHeader);
    const { items, total } = await this.orderRepository.findByPages({
      ...dto,
      organizationId,
    });

    return {
      items: items.map((order) => this.toResponse(order)),
      pagination: {
        page: dto.page,
        size: dto.size,
        total,
        totalPages: Math.ceil(total / dto.size),
      },
    };
  }

  async findById(id: string, userHeader: UserRequestHeader) {
    const order = await this.orderRepository.findById(
      id,
      this.requireOrganizationId(userHeader),
    );
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return this.toResponse(order);
  }

  async markPaid(id: string, userHeader: UserRequestHeader) {
    try {
      const result = await this.orderRepository.markPaid(
        id,
        this.requireOrganizationId(userHeader),
      );

      if (result === 'not-found') {
        throw new NotFoundException('Order not found');
      }
      if (result === 'already-paid') {
        throw new ConflictException('Order is already paid');
      }

      return this.toResponse(result);
    } catch (error) {
      this.throwIfInsufficientInventory(error);
      throw error;
    }
  }

  async create(dto: CreateOrderDto, userHeader: UserRequestHeader) {
    const organizationId = this.requireOrganizationId(userHeader);
    this.validateOrderTypeDetails(dto, true);
    await this.ensureProductsBelongToOrganization(
      dto.orderItems.map((item) => item.productId),
      organizationId,
    );
    await this.ensureCustomerExists(dto.customerId);

    try {
      const order = await this.orderRepository.create(
        organizationId,
        dto.orderNumber,
        userHeader.sub,
        dto.customerId,
        dto.type,
        {
          deliveryOrder: dto.deliveryOrder ?? undefined,
          takeawayOrder: dto.takeawayOrder ?? undefined,
          dineInOrder: dto.dineInOrder ?? undefined,
        },
        dto.orderItems,
      );
      this.throwIfOrderTypeError(order);
      return this.toResponse(order);
    } catch (error) {
      this.throwIfInsufficientInventory(error);
      this.throwIfModifierValidationError(error);
      this.throwIfDuplicateOrderNumber(error);
      throw error;
    }
  }

  async update(id: string, dto: UpdateOrderDto, userHeader: UserRequestHeader) {
    const organizationId = this.requireOrganizationId(userHeader);
    const existingOrder = await this.orderRepository.findOrderType(
      id,
      organizationId,
    );
    if (!existingOrder) {
      throw new NotFoundException('Order not found');
    }
    if (existingOrder.status === OrderStatus.PAID) {
      throw new ConflictException('Paid orders cannot be updated');
    }
    const type = dto.type ?? existingOrder.type;
    this.validateOrderTypeDetails(
      { ...dto, type },
      type !== existingOrder.type,
    );
    await this.ensureCustomerExists(dto.customerId);

    const updatedItemIds = new Set(
      dto.orderItems
        ?.map((item) => item.id)
        .filter((itemId): itemId is string => itemId !== undefined) ?? [],
    );

    if (dto.deletedOrderItemIds?.some((itemId) => updatedItemIds.has(itemId))) {
      throw new BadRequestException(
        'An order item cannot be updated and deleted in the same request',
      );
    }

    const productIds = [
      ...new Set(
        dto.orderItems
          ?.map((item) => item.productId)
          .filter(
            (productId): productId is string => productId !== undefined,
          ) ?? [],
      ),
    ];
    const products = await this.ensureProductsBelongToOrganization(
      productIds,
      organizationId,
    );

    const productsById = new Map<string, ProductByIdRecord>(
      products.map((product) => [product.id, product]),
    );
    const itemChanges = (dto.orderItems ?? []).map((item) =>
      this.toOrderItemChange(item, productsById),
    );

    const orderData: Prisma.OrderUncheckedUpdateManyInput = {
      ...(dto.orderNumber !== undefined && { orderNumber: dto.orderNumber }),
      ...(dto.customerId !== undefined && { customerId: dto.customerId }),
      ...(dto.type !== undefined && { type: dto.type }),
    };

    try {
      const order = await this.orderRepository.update(
        id,
        organizationId,
        orderData,
        itemChanges,
        dto.deletedOrderItemIds,
        {
          deliveryOrder: dto.deliveryOrder ?? undefined,
          takeawayOrder: dto.takeawayOrder ?? undefined,
          dineInOrder: dto.dineInOrder ?? undefined,
        },
      );
      if (order === 'not-found') {
        throw new NotFoundException('Order not found');
      }
      if (order === 'paid') {
        throw new ConflictException('Paid orders cannot be updated');
      }
      if (order === 'related-record-not-found') {
        throw new NotFoundException(
          'One or more order items were not found for this order',
        );
      }
      this.throwIfOrderTypeError(order);
      return this.toResponse(order);
    } catch (error) {
      this.throwIfInsufficientInventory(error);
      this.throwIfModifierValidationError(error);
      this.throwIfDuplicateOrderNumber(error);
      throw error;
    }
  }

  async delete(id: string, userHeader: UserRequestHeader) {
    let result: Awaited<ReturnType<OrderRepository['delete']>>;
    try {
      result = await this.orderRepository.delete(
        id,
        this.requireOrganizationId(userHeader),
      );
    } catch (error) {
      this.throwIfInsufficientInventory(error);
      throw error;
    }
    if (result === 'not-found') {
      throw new NotFoundException('Order not found');
    }
    if (result === 'paid') {
      throw new ConflictException('Paid orders cannot be deleted');
    }
    return true;
  }

  private requireOrganizationId(userHeader: UserRequestHeader) {
    if (!userHeader.organizationId) {
      throw new ForbiddenException('Organization userHeader is required');
    }

    return userHeader.organizationId;
  }

  private resolveSalesTrendRange(
    startDate?: Date,
    endDate?: Date,
  ): { startDate?: Date; endDate: Date } {
    if (startDate && endDate) {
      return { startDate, endDate };
    }
    const now = new Date();
    const defaultEnd = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    return { startDate: undefined, endDate: defaultEnd };
  }

  private getSalesTrendInterval(
    startDate: Date | undefined,
    endDate: Date,
  ): SalesTrendTypeEnum {
    if (!startDate) {
      return SalesTrendTypeEnum.YEAR;
    }
    if (startDate.getTime() === endDate.getTime()) {
      return SalesTrendTypeEnum.HOUR;
    }
    return endDate.getTime() <= this.addUtcMonth(startDate).getTime()
      ? SalesTrendTypeEnum.DAY
      : SalesTrendTypeEnum.MONTH;
  }

  private addUtcMonth(date: Date): Date {
    const year = date.getUTCFullYear();
    const nextMonth = date.getUTCMonth() + 1;
    const lastDayOfNextMonth = new Date(
      Date.UTC(year, nextMonth + 1, 0),
    ).getUTCDate();

    return new Date(
      Date.UTC(
        year,
        nextMonth,
        Math.min(date.getUTCDate(), lastDayOfNextMonth),
        date.getUTCHours(),
        date.getUTCMinutes(),
        date.getUTCSeconds(),
        date.getUTCMilliseconds(),
      ),
    );
  }

  private getBucketStart(date: Date, interval: SalesTrendTypeEnum): Date {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const day = date.getUTCDate();

    if (interval === SalesTrendTypeEnum.HOUR) {
      return new Date(Date.UTC(year, month, day, date.getUTCHours()));
    }
    if (interval === SalesTrendTypeEnum.MONTH) {
      return new Date(Date.UTC(year, month, 1));
    }
    if (interval === SalesTrendTypeEnum.YEAR) {
      return new Date(Date.UTC(year, 0, 1));
    }
    return new Date(Date.UTC(year, month, day));
  }

  private advanceBucket(date: Date, interval: SalesTrendTypeEnum): Date {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const day = date.getUTCDate();

    if (interval === SalesTrendTypeEnum.HOUR) {
      return new Date(Date.UTC(year, month, day, date.getUTCHours() + 1));
    }
    if (interval === SalesTrendTypeEnum.MONTH) {
      return new Date(Date.UTC(year, month + 1, 1));
    }
    if (interval === SalesTrendTypeEnum.YEAR) {
      return new Date(Date.UTC(year + 1, 0, 1));
    }
    return new Date(Date.UTC(year, month, day + 1));
  }

  private formatBucketDate(date: Date, interval: SalesTrendTypeEnum): string {
    return interval === SalesTrendTypeEnum.HOUR
      ? date.toISOString()
      : this.formatUtcDate(date);
  }

  private formatUtcDate(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  private async ensureProductsBelongToOrganization(
    productIds: string[],
    organizationId: string,
  ) {
    const ids = [...new Set(productIds)];
    if (!ids.length) {
      return [];
    }
    const products = await this.orderRepository.findProductsByIds(
      organizationId,
      ids,
    );
    if (products.length !== ids.length) {
      throw new NotFoundException(
        'One or more products were not found in this organization',
      );
    }
    return products;
  }

  private async ensureCustomerExists(customerId?: string | null) {
    if (customerId && !(await this.orderRepository.findUserById(customerId))) {
      throw new NotFoundException('Customer was not found');
    }
  }

  private toOrderItemChange(
    item: UpdateOrderItemDto,
    productsById: Map<string, ProductByIdRecord>,
  ): OrderItemChange {
    if (!item.id) {
      if (item.productId === undefined || item.quantity === undefined) {
        throw new BadRequestException(
          'New order items require productId and quantity',
        );
      }
      return {
        productId: item.productId,
        quantity: item.quantity,
        modifierOptionIds: item.modifierOptionIds ?? [],
        itemData: {},
        createData: {
          product: { connect: { id: item.productId } },
          quantity: item.quantity,
          unitPrice: productsById.get(item.productId)!.sellingPrice,
        },
      };
    }

    return {
      id: item.id,
      ...(item.productId !== undefined && { productId: item.productId }),
      ...(item.quantity !== undefined && { quantity: item.quantity }),
      ...(item.modifierOptionIds !== undefined && {
        modifierOptionIds: item.modifierOptionIds,
      }),
      itemData: {
        ...(item.productId !== undefined && {
          product: { connect: { id: item.productId } },
        }),
        ...(item.quantity !== undefined && { quantity: item.quantity }),
      },
    };
  }

  private toResponse(order: OrderRecord): OrderResponseDto {
    return {
      id: order.id,
      organizationId: order.organizationId,
      cashierId: order.cashierId,
      cashierName: order.cashier?.name ?? null,
      customerId: order.customerId,
      type: order.type,
      referenceId: order.referenceId,
      deliveryOrder: order.deliveryOrder
        ? {
            id: order.deliveryOrder.id,
            deliveryFee: order.deliveryOrder.deliveryFee.toNumber(),
            name: order.deliveryOrder.name,
            address: order.deliveryOrder.address,
            phone: order.deliveryOrder.phone,
            latitude: order.deliveryOrder.latitude.toNumber(),
            longitude: order.deliveryOrder.longitude.toNumber(),
          }
        : null,
      takeawayOrder: order.takeawayOrder
        ? {
            id: order.takeawayOrder.id,
            name: order.takeawayOrder.name,
            phone: order.takeawayOrder.phone,
            pickUpTime: order.takeawayOrder.pickUpTime,
          }
        : null,
      dineInOrder: order.dineInOrder
        ? {
            id: order.dineInOrder.id,
            tableId: order.dineInOrder.tableId,
            name: order.dineInOrder.name,
            guestCount: order.dineInOrder.guestCount,
            table: {
              id: order.dineInOrder.table.id,
              tableNumber: order.dineInOrder.table.tableNumber,
              name: order.dineInOrder.table.name,
              capacity: order.dineInOrder.table.capacity,
              status: order.dineInOrder.table.status,
            },
          }
        : null,
      orderNumber: order.orderNumber,
      totalAmount: order.totalAmount.toNumber(),
      totalQuantity: order.totalQuantity,
      status: order.status,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      orderItems: order.items.map((item) => {
        const modifierTotal = item.modifiers.reduce(
          (total, modifier) => total.plus(modifier.unitPrice),
          new Prisma.Decimal(0),
        );
        const unitTotal = item.unitPrice.plus(modifierTotal);
        const subtotal = unitTotal.mul(item.quantity);

        return {
          id: item.id,
          quantity: item.quantity,
          unitPrice: item.unitPrice.toNumber(),
          unitCost:
            item.costingStatus === CostingStatus.UNKNOWN
              ? null
              : item.unitCost.toNumber(),
          costingStatus: item.costingStatus,
          modifierTotal: modifierTotal.toNumber(),
          unitTotal: unitTotal.toNumber(),
          subtotal: subtotal.toNumber(),
          product: item.product,
          modifiers: item.modifiers.map((modifier) => ({
            id: modifier.id,
            modifierGroupId: modifier.modifierGroupId,
            modifierOptionId: modifier.modifierOptionId,
            groupName: modifier.groupName,
            optionName: modifier.optionName,
            unitPrice: modifier.unitPrice.toNumber(),
            inventoryItemId: modifier.inventoryItemId,
            inventoryQuantity: modifier.inventoryQuantity?.toNumber() ?? null,
            sortOrder: modifier.sortOrder,
          })),
        };
      }),
    };
  }

  private validateOrderTypeDetails(
    dto: {
      type: OrderType;
      deliveryOrder?: CreateDeliveryOrderDto | UpdateDeliveryOrderDto;
      takeawayOrder?: CreateTakeawayOrderDto | UpdateTakeawayOrderDto;
      dineInOrder?: CreateDineInOrderDto | UpdateDineInOrderDto;
    },
    requireDetails: boolean,
  ) {
    const detailsByType = {
      [OrderType.DELIVERY]: dto.deliveryOrder,
      [OrderType.TAKEAWAY]: dto.takeawayOrder,
      [OrderType.DINE_IN]: dto.dineInOrder,
    };
    const providedTypes = Object.entries(detailsByType)
      .filter(([, details]) => details !== undefined && details !== null)
      .map(([orderType]) => orderType);

    if (
      providedTypes.some((providedType) => providedType !== dto.type) ||
      providedTypes.length > 1
    ) {
      throw new BadRequestException(
        'Only the detail object matching the order type may be provided',
      );
    }

    const details = detailsByType[dto.type];
    if (requireDetails && !details) {
      throw new BadRequestException(
        `${dto.type} orders require their matching detail object`,
      );
    }

    if (requireDetails && details) {
      const requiredFields: Record<OrderType, string[]> = {
        [OrderType.DELIVERY]: [
          'deliveryFee',
          'name',
          'address',
          'phone',
          'latitude',
          'longitude',
        ],
        [OrderType.TAKEAWAY]: ['name'],
        [OrderType.DINE_IN]: ['tableId'],
      };
      const missingFields = requiredFields[dto.type].filter(
        (field) => Reflect.get(details, field) === undefined,
      );
      if (missingFields.length) {
        throw new BadRequestException(
          `${dto.type} order details require: ${missingFields.join(', ')}`,
        );
      }
    }
  }

  private throwIfOrderTypeError(
    result: string | OrderRecord,
  ): asserts result is OrderRecord {
    if (typeof result !== 'string') {
      return;
    }
    if (result === 'type-details-required') {
      throw new BadRequestException(
        'The order type requires its matching detail object',
      );
    }
    if (result === 'table-not-found') {
      throw new NotFoundException(
        'The selected table was not found in this organization',
      );
    }
    if (result === 'guest-count-exceeds-capacity') {
      throw new BadRequestException(
        'guestCount cannot exceed the table capacity',
      );
    }
    if (result === 'type-detail-not-found') {
      throw new NotFoundException('Order type details were not found');
    }
  }

  private throwIfDuplicateOrderNumber(error: unknown): void {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'An order with this number already exists in this organization',
      );
    }
  }

  private throwIfInsufficientInventory(error: unknown): void {
    if (
      error instanceof InsufficientOrderInventoryError ||
      error instanceof OrderInventoryReferenceError ||
      error instanceof InsufficientManualProductStockError
    ) {
      throw new ConflictException(error.message);
    }
    if (error instanceof InvalidManualProductStockError) {
      throw new BadRequestException(error.message);
    }
    if (error instanceof InvalidManualProductCostError) {
      throw new BadRequestException(error.message);
    }
  }

  private throwIfModifierValidationError(error: unknown): void {
    if (error instanceof OrderModifierValidationError) {
      if (error.code === 'product-not-found') {
        throw new NotFoundException(error.message);
      }
      throw new BadRequestException(error.message);
    }
  }
}
