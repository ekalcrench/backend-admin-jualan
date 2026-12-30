import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { OrganizationRoles } from '../auth/decorators/organization-roles.decorator.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { GetByPagesDto } from './dto/get-by-pages.dto.js';
import { ProductGetByPagesResponseDto } from './dto/get-by-pages-response.dto.js';
import { ProductResponseDto } from './dto/product-response.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { UpdateProductActiveStatusDto } from './dto/update-product-active-status.dto.js';
import { ProductService } from './product.service.js';
import { ProductOptionsResponseDto } from './dto/product-options-response.dto.js';
import { ProductOverviewResponseDto } from './dto/product-overview-response.dto.js';
import { GetProductOptionsDto } from './dto/get-product-options.dto.js';
import type { AuthenticatedRequest } from '../common/types/authenticated-request.types.js';
import { OrganizationUserRole } from '../../prisma/generated/prisma/enums.js';

@ApiTags('products')
@Controller('products')
export class ProductController {
  constructor(private readonly productService: ProductService) {}

  @Get()
  @OrganizationRoles(OrganizationUserRole.OWNER, OrganizationUserRole.ADMIN)
  @ApiOperation({ summary: 'Retrieve products by pages' })
  @ApiOkResponse({ type: ProductGetByPagesResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid request payload' })
  findByPages(
    @Query() query: GetByPagesDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.productService.findByPages(query, request.user);
  }

  @Get('options')
  @OrganizationRoles(
    OrganizationUserRole.OWNER,
    OrganizationUserRole.ADMIN,
    OrganizationUserRole.MEMBER,
  )
  @ApiOperation({
    summary: 'Retrieve product options, optionally only active products',
  })
  @ApiOkResponse({ type: ProductOptionsResponseDto, isArray: true })
  findOptions(
    @Query() query: GetProductOptionsDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.productService.findOptions(query, request.user);
  }

  @Get('lowest-stocks')
  @OrganizationRoles(OrganizationUserRole.OWNER, OrganizationUserRole.ADMIN)
  @ApiOperation({
    summary: 'Retrieve products with the lowest available stock',
  })
  @ApiOkResponse({ type: ProductOverviewResponseDto, isArray: true })
  findOverview(@Req() request: AuthenticatedRequest) {
    return this.productService.findOverview(request.user);
  }

  @Get(':id')
  @OrganizationRoles(OrganizationUserRole.OWNER, OrganizationUserRole.ADMIN)
  @ApiOperation({ summary: 'Retrieve a product by id' })
  @ApiParam({ name: 'id', description: 'Product UUID' })
  @ApiOkResponse({ type: ProductResponseDto })
  @ApiNotFoundResponse({ description: 'Product not found' })
  findById(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.productService.findById(id, request.user);
  }

  @Post()
  @OrganizationRoles(OrganizationUserRole.OWNER, OrganizationUserRole.ADMIN)
  @ApiOperation({ summary: 'Create a product and its ingredients' })
  @ApiCreatedResponse({ type: ProductResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid request payload' })
  @ApiConflictResponse({
    description: 'A product with this name already exists',
  })
  create(@Body() dto: CreateProductDto, @Req() request: AuthenticatedRequest) {
    return this.productService.create(dto, request.user);
  }

  @Patch(':id')
  @OrganizationRoles(OrganizationUserRole.OWNER, OrganizationUserRole.ADMIN)
  @ApiOperation({
    summary:
      'Update a product, supplied ingredient changes, and delete selected ingredients; omitted ingredients are unchanged',
  })
  @ApiParam({ name: 'id', description: 'Product UUID' })
  @ApiOkResponse({ type: ProductResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid request payload' })
  @ApiNotFoundResponse({ description: 'Product not found' })
  @ApiConflictResponse({
    description: 'A product with this name already exists',
  })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.productService.update(id, dto, request.user);
  }

  @Post(':id/activate')
  @OrganizationRoles(OrganizationUserRole.OWNER, OrganizationUserRole.ADMIN)
  @ApiOperation({ summary: 'Activate or deactivate a product' })
  @ApiParam({ name: 'id', description: 'Product UUID' })
  @ApiOkResponse({
    schema: {
      type: 'object',
      properties: { isActive: { type: 'boolean', example: true } },
    },
  })
  @ApiBadRequestResponse({ description: 'Invalid request payload' })
  @ApiNotFoundResponse({ description: 'Product not found' })
  @HttpCode(HttpStatus.OK)
  updateActiveStatus(
    @Param('id') id: string,
    @Body() dto: UpdateProductActiveStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.productService.updateActiveStatus(id, dto, request.user);
  }

  @Delete(':id')
  @OrganizationRoles(OrganizationUserRole.OWNER, OrganizationUserRole.ADMIN)
  @ApiOperation({ summary: 'Delete a product and its ingredients' })
  @ApiParam({ name: 'id', description: 'Product UUID' })
  @ApiOkResponse({
    description: 'Product and its ingredients deleted successfully',
    type: Boolean,
  })
  @ApiNotFoundResponse({ description: 'Product not found' })
  @ApiConflictResponse({
    description:
      'Produk tidak dapat dihapus karena sudah dipakai untuk transaksi',
  })
  delete(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.productService.delete(id, request.user);
  }
}
