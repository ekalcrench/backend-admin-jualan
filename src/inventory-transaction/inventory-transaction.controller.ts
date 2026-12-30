import { Controller, Get, Query, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { OrganizationRoles } from '../auth/decorators/organization-roles.decorator.js';
import type { AuthenticatedRequest } from '../common/types/authenticated-request.types.js';
import { GetInventoryTransactionByPagesDto } from './dto/get-inventory-transaction-by-pages.dto.js';
import { GetInventoryTransactionByPagesResponseDto } from './dto/get-inventory-transaction-by-pages-response.dto.js';
import { InventoryTransactionService } from './inventory-transaction.service.js';
import { OrganizationUserRole } from '../../prisma/generated/prisma/enums.js';

@ApiTags('inventory-transactions')
@Controller('inventory-transactions')
export class InventoryTransactionController {
  constructor(
    private readonly inventoryTransactionService: InventoryTransactionService,
  ) {}

  @Get()
  @OrganizationRoles(
    OrganizationUserRole.OWNER,
    OrganizationUserRole.ADMIN,
    OrganizationUserRole.MEMBER,
  )
  @ApiOperation({ summary: 'Retrieve inventory transactions by pages' })
  @ApiOkResponse({ type: GetInventoryTransactionByPagesResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid request payload' })
  findByPages(
    @Query() query: GetInventoryTransactionByPagesDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.inventoryTransactionService.findByPages(query, request.user);
  }
}
