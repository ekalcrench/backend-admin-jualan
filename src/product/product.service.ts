import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../prisma/generated/prisma/client.js';
import {
  ProductCostingMethod,
  ProductStockManagement,
} from '../../prisma/generated/prisma/enums.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { GetByPagesDto } from './dto/get-by-pages.dto.js';
import { GetProductOptionsDto } from './dto/get-product-options.dto.js';
import { UpdateProductIngredientDto } from './dto/update-product-ingredient.dto.js';
import { UpdateProductActiveStatusDto } from './dto/update-product-active-status.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { ProductRepository } from './product.repository.js';
import { ProductIngredientChange } from './types/product-ingredient-change.type.js';
import { ProductOptionsResponseDto } from './dto/product-options-response.dto.js';
import { ProductOverviewResponseDto } from './dto/product-overview-response.dto.js';
import { ProductRecord } from './types/product-record.types.js';
import { ProductOptionsRecord } from './types/product-options-record.types.js';
import { UserRequestHeader } from '../common/types/user-request-header.types.js';

@Injectable()
export class ProductService {
  constructor(private readonly productRepository: ProductRepository) {}

  async findByPages(dto: GetByPagesDto, userHeader: UserRequestHeader) {
    const { items, total } = await this.productRepository.findByPages({
      ...dto,
      organizationId: this.requireOrganizationId(userHeader),
    });
    const remainingStockByInventoryItemId =
      await this.getRemainingStockByInventoryItemIds(
        items.flatMap((product) =>
          product.productIngredients.map(
            (ingredient) => ingredient.inventoryItemId,
          ),
        ),
      );

    return {
      items: items.map((product) =>
        this.toResponse(product, remainingStockByInventoryItemId),
      ),
      pagination: {
        page: dto.page,
        size: dto.size,
        total,
        totalPages: Math.ceil(total / dto.size),
      },
    };
  }

  async findOptions(dto: GetProductOptionsDto, userHeader: UserRequestHeader) {
    const products = await this.productRepository.findOptions(
      this.requireOrganizationId(userHeader),
      dto.activeOnly ?? false,
    );
    const remainingStockByInventoryItemId =
      await this.getRemainingStockByInventoryItemIds(
        products.flatMap((product) =>
          product.productIngredients.map(
            (ingredient) => ingredient.inventoryItemId,
          ),
        ),
      );

    return products.map((product) =>
      this.toOptionsResponse(product, remainingStockByInventoryItemId),
    );
  }

  async findOverview(
    userHeader: UserRequestHeader,
  ): Promise<ProductOverviewResponseDto[]> {
    const products = await this.productRepository.findOverview(
      this.requireOrganizationId(userHeader),
    );
    const remainingStockByInventoryItemId =
      await this.getRemainingStockByInventoryItemIds(
        products.flatMap((product) =>
          product.productIngredients.map(
            (ingredient) => ingredient.inventoryItemId,
          ),
        ),
      );

    if (!products.length) {
      return [];
    }

    const stocks = products
      .map((product) => ({
        name: product.name,
        stock: this.calculateProductStock(
          product,
          remainingStockByInventoryItemId,
        ),
      }))
      .filter(
        (product): product is { name: string; stock: number } =>
          product.stock !== null,
      );
    if (!stocks.length) {
      return [];
    }
    const lowestStock = Math.min(...stocks.map(({ stock }) => stock));

    return stocks.filter(({ stock }) => stock === lowestStock);
  }

  async findById(id: string, userHeader: UserRequestHeader) {
    const product = await this.productRepository.findById(
      id,
      this.requireOrganizationId(userHeader),
    );

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const remainingStockByInventoryItemId =
      await this.getRemainingStockByInventoryItemIds(
        product.productIngredients.map(
          (ingredient) => ingredient.inventoryItemId,
        ),
      );
    return this.toResponse(product, remainingStockByInventoryItemId);
  }

  async create(dto: CreateProductDto, userHeader: UserRequestHeader) {
    const organizationId = this.requireOrganizationId(userHeader);
    const stockManagement =
      dto.stockManagement ?? ProductStockManagement.UNTRACKED;
    this.validateStockSettings(stockManagement, dto.stock);
    const costingMethod = dto.costingMethod ?? ProductCostingMethod.AUTOMATIC;
    this.validateCostSettings(costingMethod, dto.manualCost);
    await this.ensureInventoryItemsBelongToOrganization(
      dto.productIngredients ?? [],
      organizationId,
    );

    try {
      const product = await this.productRepository.create(
        organizationId,
        {
          name: dto.name,
          sellingPrice: dto.sellingPrice,
          costingMethod,
          manualCost: dto.manualCost ?? null,
          isActive: true,
          stockManagement,
          stock: dto.stock ?? null,
          inventoryPolicy: dto.inventoryPolicy,
        },
        dto.productIngredients ?? [],
      );
      const remainingStockByInventoryItemId =
        await this.getRemainingStockByInventoryItemIds(
          product.productIngredients.map(
            (ingredient) => ingredient.inventoryItemId,
          ),
        );
      return this.toResponse(product, remainingStockByInventoryItemId);
    } catch (error) {
      this.throwIfDuplicateName(error);
      throw error;
    }
  }

  async update(
    id: string,
    dto: UpdateProductDto,
    userHeader: UserRequestHeader,
  ) {
    const organizationId = this.requireOrganizationId(userHeader);
    const existingProduct = await this.ensureExists(id, organizationId);
    const costingMethod = dto.costingMethod ?? existingProduct.costingMethod;
    const manualCost =
      dto.manualCost !== undefined
        ? dto.manualCost
        : (existingProduct.manualCost?.toNumber() ?? null);
    this.validateCostSettings(costingMethod, manualCost);
    const stockManagement =
      dto.stockManagement ?? existingProduct.stockManagement;
    this.validateStockSettings(
      stockManagement,
      dto.stock !== undefined ? dto.stock : existingProduct.stock,
      dto.stock !== undefined,
    );

    const ingredientChanges = (dto.productIngredients ?? []).map((ingredient) =>
      this.toProductIngredientChange(ingredient),
    );
    const updatedProductIngredientIds = new Set(
      dto.productIngredients
        ?.map((ingredient) => ingredient.id)
        .filter(
          (ingredientId): ingredientId is string => ingredientId !== undefined,
        ) ?? [],
    );

    if (
      dto.deletedProductIngredientIds?.some((ingredientId) =>
        updatedProductIngredientIds.has(ingredientId),
      )
    ) {
      throw new BadRequestException(
        'A product ingredient cannot be updated and deleted in the same request',
      );
    }

    const inventoryItemsToValidate = (dto.productIngredients ?? [])
      .filter(
        (
          ingredient,
        ): ingredient is UpdateProductIngredientDto & {
          inventoryItemId: string;
        } => ingredient.inventoryItemId !== undefined,
      )
      .map((ingredient) => ({
        inventoryItemId: ingredient.inventoryItemId,
      }));
    if (inventoryItemsToValidate.length) {
      await this.ensureInventoryItemsBelongToOrganization(
        inventoryItemsToValidate,
        organizationId,
      );
    }

    const productData: Prisma.ProductUpdateInput = {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.sellingPrice !== undefined && {
        sellingPrice: dto.sellingPrice,
      }),
      ...(dto.costingMethod !== undefined && {
        costingMethod: dto.costingMethod,
      }),
      ...(dto.manualCost !== undefined && { manualCost: dto.manualCost }),
      ...(dto.stockManagement !== undefined && {
        stockManagement: dto.stockManagement,
      }),
      ...(dto.stock !== undefined && {
        stock: dto.stock,
      }),
      ...(dto.stock === undefined &&
        dto.stockManagement !== undefined &&
        stockManagement !== ProductStockManagement.MANUAL && {
          stock: null,
        }),
      ...(dto.inventoryPolicy !== undefined && {
        inventoryPolicy: dto.inventoryPolicy,
      }),
    };

    try {
      const product = await this.productRepository.update(
        id,
        productData,
        ingredientChanges,
        dto.deletedProductIngredientIds,
      );
      if (product === 'related-record-not-found') {
        throw new NotFoundException(
          'One or more product ingredients were not found for this product',
        );
      }
      const remainingStockByInventoryItemId =
        await this.getRemainingStockByInventoryItemIds(
          product.productIngredients.map(
            (ingredient) => ingredient.inventoryItemId,
          ),
        );
      return this.toResponse(product, remainingStockByInventoryItemId);
    } catch (error) {
      this.throwIfDuplicateName(error);
      throw error;
    }
  }

  async updateActiveStatus(
    id: string,
    dto: UpdateProductActiveStatusDto,
    userHeader: UserRequestHeader,
  ) {
    const organizationId = this.requireOrganizationId(userHeader);
    await this.ensureExists(id, organizationId);

    const product = await this.productRepository.updateActiveStatus(
      id,
      dto.isActive,
    );
    return { isActive: product.isActive };
  }

  async delete(id: string, userHeader: UserRequestHeader) {
    const result = await this.productRepository.delete(
      id,
      this.requireOrganizationId(userHeader),
    );

    if (result === 'not-found') {
      throw new NotFoundException('Product not found');
    }
    if (result === 'has-orders') {
      throw new ConflictException(
        'Produk tidak dapat dihapus karena sudah dipakai untuk transaksi',
      );
    }

    return true;
  }

  private requireOrganizationId(userHeader: UserRequestHeader) {
    if (!userHeader.organizationId) {
      throw new ForbiddenException('Organization userHeader is required');
    }

    return userHeader.organizationId;
  }

  private async ensureExists(id: string, organizationId: string) {
    const product = await this.productRepository.findById(id, organizationId);
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  private validateStockSettings(
    stockManagement: ProductStockManagement,
    stock: number | null | undefined,
    stockWasProvided = stock !== undefined,
  ) {
    if (
      stockManagement === ProductStockManagement.MANUAL &&
      (stock === null || stock === undefined)
    ) {
      throw new BadRequestException(
        'A non-negative stock value is required for MANUAL stock management',
      );
    }
    if (stockWasProvided && stockManagement !== ProductStockManagement.MANUAL) {
      throw new BadRequestException(
        'stock can only be set when stockManagement is MANUAL',
      );
    }
  }

  private validateCostSettings(
    costingMethod: ProductCostingMethod,
    manualCost: number | null | undefined,
  ) {
    if (
      costingMethod === ProductCostingMethod.MANUAL &&
      (manualCost === null || manualCost === undefined)
    ) {
      throw new BadRequestException(
        'A non-negative manual cost is required for MANUAL costing',
      );
    }
  }

  private async ensureInventoryItemsBelongToOrganization(
    ingredients: Array<{ inventoryItemId: string }>,
    organizationId: string,
  ) {
    const ids = [
      ...new Set(ingredients.map((ingredient) => ingredient.inventoryItemId)),
    ];
    if (!ids.length) {
      return;
    }

    const inventoryItems = await this.productRepository.findInventoryItemsByIds(
      organizationId,
      ids,
    );
    if (inventoryItems.length !== ids.length) {
      throw new BadRequestException(
        'One or more inventory items are unavailable for this organization',
      );
    }
  }

  private toProductIngredientChange(
    ingredient: UpdateProductIngredientDto,
  ): ProductIngredientChange {
    if (!ingredient.id) {
      if (
        ingredient.inventoryItemId === undefined ||
        ingredient.quantity === undefined
      ) {
        throw new BadRequestException(
          'New product ingredients require inventoryItemId and quantity',
        );
      }

      return {
        ingredientData: {},
        createData: {
          inventoryItem: { connect: { id: ingredient.inventoryItemId } },
          quantity: ingredient.quantity,
        },
      };
    }

    return {
      id: ingredient.id,
      ingredientData: {
        ...(ingredient.inventoryItemId !== undefined && {
          inventoryItemId: ingredient.inventoryItemId,
        }),
        ...(ingredient.quantity !== undefined && {
          quantity: ingredient.quantity,
        }),
      },
    };
  }

  private toOptionsResponse(
    product: ProductOptionsRecord,
    remainingStockByInventoryItemId: Map<string, Prisma.Decimal>,
  ): ProductOptionsResponseDto {
    return {
      id: product.id,
      name: product.name,
      sellingPrice: product.sellingPrice.toNumber(),
      stockManagement: product.stockManagement,
      inventoryPolicy: product.inventoryPolicy,
      stock: this.calculateProductStock(
        product,
        remainingStockByInventoryItemId,
      ),
    };
  }

  private toResponse(
    product: ProductRecord,
    remainingStockByInventoryItemId: Map<string, Prisma.Decimal>,
  ) {
    return {
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
      id: product.id,
      organizationId: product.organizationId,
      name: product.name,
      sellingPrice: product.sellingPrice.toNumber(),
      costingMethod: product.costingMethod,
      manualCost: product.manualCost?.toNumber() ?? null,
      isActive: product.isActive,
      stockManagement: product.stockManagement,
      inventoryPolicy: product.inventoryPolicy,
      stock: this.calculateProductStock(
        product,
        remainingStockByInventoryItemId,
      ),
      productIngredients: product.productIngredients.map((ingredient) => ({
        id: ingredient.id,
        quantity: ingredient.quantity.toNumber(),
        unitCost: ingredient.inventoryItem.lots[0]?.unitCost.toNumber() ?? null,
        inventoryItem: {
          id: ingredient.inventoryItem.id,
          name: ingredient.inventoryItem.name,
          unit: ingredient.inventoryItem.unit,
        },
      })),
    };
  }

  private async getRemainingStockByInventoryItemIds(ids: string[]) {
    const uniqueIds = [...new Set(ids)];
    const inventoryLots =
      await this.productRepository.findRemainingStockByInventoryItemIds(
        uniqueIds,
      );

    return new Map<string, Prisma.Decimal>(
      inventoryLots.map(
        (lot) =>
          [
            lot.inventoryItemId,
            lot._sum.remainingQuantity ?? new Prisma.Decimal(0),
          ] as [string, Prisma.Decimal],
      ),
    );
  }

  private calculateProductStock(
    product: {
      stockManagement: ProductStockManagement;
      stock: number | null;
      productIngredients: Array<{
        inventoryItemId: string;
        quantity: Prisma.Decimal;
      }>;
    },
    remainingStockByInventoryItemId: Map<string, Prisma.Decimal>,
  ): number | null {
    if (product.stockManagement === ProductStockManagement.UNTRACKED) {
      return null;
    }
    if (product.stockManagement === ProductStockManagement.MANUAL) {
      return product.stock;
    }

    return this.calculateInventoryStock(
      product.productIngredients,
      remainingStockByInventoryItemId,
    );
  }

  private calculateInventoryStock(
    ingredients: Array<{ inventoryItemId: string; quantity: Prisma.Decimal }>,
    remainingStockByInventoryItemId: Map<string, Prisma.Decimal>,
  ) {
    if (!ingredients.length) {
      return 0;
    }

    return Math.min(
      ...ingredients.map((ingredient) =>
        (
          remainingStockByInventoryItemId.get(ingredient.inventoryItemId) ??
          new Prisma.Decimal(0)
        )
          .div(ingredient.quantity)
          .floor()
          .toNumber(),
      ),
    );
  }

  private throwIfDuplicateName(error: unknown): void {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'A product with this name already exists in this organization',
      );
    }
  }
}
