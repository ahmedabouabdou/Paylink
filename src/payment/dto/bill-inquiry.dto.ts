
import {
  IsObject,
  IsUUID,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class BillInquiryDto {
  @ApiProperty({
    description: 'Biller identifier',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsUUID()
  billerId!: string;

  @ApiProperty({
    description: 'Biller service identifier',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440001',
  })
  @IsUUID()
  serviceId!: string;

  @ApiProperty({
    description: 'Customer input values required for the bill inquiry',
    type: 'object',
    additionalProperties: { type: 'string' },
    example: {
      accountNumber: '1234567890',
    },
  })
  @IsObject()
  customerInput!: Record<string, string>;
}
