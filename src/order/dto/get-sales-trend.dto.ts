import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsEnum, IsOptional } from 'class-validator';

export enum SalesTrendGroupBy {
  DAY = 'day',
  WEEK = 'week',
  MONTH = 'month',
}

export class GetSalesTrendDto {
  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-12-01',
  })
  @Type(() => Date)
  @IsDate()
  @IsOptional()
  startDate?: Date;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-12-31',
  })
  @Type(() => Date)
  @IsDate()
  @IsOptional()
  endDate?: Date;

  @ApiPropertyOptional({
    enum: SalesTrendGroupBy,
    default: SalesTrendGroupBy.DAY,
    example: SalesTrendGroupBy.DAY,
  })
  @IsEnum(SalesTrendGroupBy)
  @IsOptional()
  groupBy: SalesTrendGroupBy = SalesTrendGroupBy.DAY;
}
