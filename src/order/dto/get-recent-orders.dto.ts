import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class GetRecentOrdersDto {
  @ApiPropertyOptional({
    type: Number,
    default: 5,
    minimum: 1,
    maximum: 50,
    example: 5,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  @IsOptional()
  limit: number = 5;
}
