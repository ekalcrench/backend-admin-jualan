import { ApiProperty } from '@nestjs/swagger';

export class SalesTrendPointResponseDto {
  @ApiProperty({ example: '2026-12-01' })
  date!: string;

  @ApiProperty({ minimum: 0, example: 1500000 })
  revenue!: number;

  @ApiProperty({ nullable: true, example: 550000 })
  grossProfit!: number | null;
}

export class SalesTrendResponseDto {
  @ApiProperty({ type: [SalesTrendPointResponseDto] })
  data!: SalesTrendPointResponseDto[];
}
