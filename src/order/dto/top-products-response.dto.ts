import { ApiProperty } from '@nestjs/swagger';

export class TopProductItemResponseDto {
  @ApiProperty({ format: 'uuid' })
  productId!: string;

  @ApiProperty({ example: 'Soto Padang Ayam' })
  productName!: string;

  @ApiProperty({ minimum: 0, example: 42 })
  totalQuantity!: number;

  @ApiProperty({ minimum: 0, example: 1050000 })
  totalRevenue!: number;

  @ApiProperty({ nullable: true, example: 420000 })
  totalGrossProfit!: number | null;
}

export class TopProductsResponseDto {
  @ApiProperty({ type: [TopProductItemResponseDto] })
  data!: TopProductItemResponseDto[];
}
