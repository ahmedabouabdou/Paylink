
import {
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
} from 'class-validator';
import {
  ApiProperty,
  ApiPropertyOptional,
} from '@nestjs/swagger';

type CustomerInput = {
  [key: string]: string;
};

export class CreatePaymentDto {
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
    description: 'Payment amount in EGP, between 5.00 and 10000.00 with at most 2 decimal places',
    example: '150.50',
    pattern: '^(?:[5-9](?:\\.\\d{1,2})?|[1-9]\\d(?:\\.\\d{1,2})?|[1-9]\\d{2}(?:\\.\\d{1,2})?|[1-9]\\d{3}(?:\\.\\d{1,2})?|10000(?:\\.0{1,2})?)$',
  })
  @IsString()
  @Matches(
    /^(?:[5-9](?:\.\d{1,2})?|[1-9]\d(?:\.\d{1,2})?|[1-9]\d{2}(?:\.\d{1,2})?|[1-9]\d{3}(?:\.\d{1,2})?|10000(?:\.0{1,2})?)$/,
    {
      message:
        'Bill amount must be between 5.00 and 10000.00 EGP with at most 2 decimal places',
    },
  )
  billAmount!: string;

  @ApiProperty({
    description: 'Customer input values required for the payment',
    type: 'object',
    additionalProperties: { type: 'string' },
    example: {
      accountNumber: '1234567890',
    },
  })
  @IsObject()
  customerInput!: CustomerInput;

  @ApiPropertyOptional({
    description: 'Optional customer account identifier',
    format: 'uuid',
    example: '550e8400-e29b-41d4-a716-446655440002',
  })
  @IsOptional()
  @IsUUID()
  customerAccountId?: string;
}
