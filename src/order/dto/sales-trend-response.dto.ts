import { ApiProperty } from '@nestjs/swagger';
import { SalesTrendTypeEnum } from '../enum/sales-trend-type.enum.js';

export class SalesTrendPointResponseDto {
  @ApiProperty({
    description:
      'UTC bucket start; hourly buckets use an ISO timestamp, larger buckets use a date.',
    example: '2026-12-01T08:00:00.000Z',
  })
  date!: string;

  @ApiProperty({ minimum: 0, example: 1500000 })
  revenue!: number;

  @ApiProperty({ example: 550000 })
  grossProfit!: number;
}

export class SalesTrendResponseDto {
  @ApiProperty({
    enum: SalesTrendTypeEnum,
    example: SalesTrendTypeEnum.DAY,
    description: 'Date bucket interval used by the sales trend',
  })
  type!: SalesTrendTypeEnum;

  @ApiProperty({ type: [SalesTrendPointResponseDto] })
  items!: SalesTrendPointResponseDto[];
}
