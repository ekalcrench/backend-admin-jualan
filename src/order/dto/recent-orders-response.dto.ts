import { ApiProperty } from '@nestjs/swagger';
import {
  OrderStatus,
  OrderType,
} from '../../../prisma/generated/prisma/enums.js';

export class RecentOrderItemResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'INV-001' })
  orderNumber!: string;

  @ApiProperty({ enum: OrderType })
  type!: OrderType;

  @ApiProperty({ nullable: true, example: 'Budi' })
  customerName!: string | null;

  @ApiProperty({ minimum: 0, example: 55000 })
  totalAmount!: number;

  @ApiProperty({ enum: OrderStatus })
  status!: OrderStatus;

  @ApiProperty()
  createdAt!: Date;
}

export class RecentOrdersResponseDto {
  @ApiProperty({ type: [RecentOrderItemResponseDto] })
  data!: RecentOrderItemResponseDto[];
}
