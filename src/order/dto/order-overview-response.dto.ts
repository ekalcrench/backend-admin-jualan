import { ApiProperty } from '@nestjs/swagger';

export class OrderOverviewResponseDto {
  @ApiProperty({ minimum: 0 })
  totalOrder!: number;

  @ApiProperty({ minimum: 0 })
  totalAmount!: number;

  @ApiProperty({ minimum: 0 })
  totalQuantity!: number;

  @ApiProperty({ minimum: 0 })
  totalGrossProfit!: number;

  @ApiProperty({ minimum: 0 })
  prevTotalOrder!: number;

  @ApiProperty({ minimum: 0 })
  prevTotalAmount!: number;

  @ApiProperty({ minimum: 0 })
  prevTotalQuantity!: number;

  @ApiProperty({ minimum: 0 })
  prevTotalGrossProfit!: number;
}
