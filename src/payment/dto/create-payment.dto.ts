import {
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
} from 'class-validator';

type CustomerInput = {
  [key: string]: string;
};

export class CreatePaymentDto {
  @IsUUID()
  billerId!: string;

  @IsUUID()
  serviceId!: string;

  @IsString()
  @Matches(
    /^(?:[5-9](?:\.\d{1,2})?|[1-9]\d(?:\.\d{1,2})?|[1-9]\d{2}(?:\.\d{1,2})?|[1-9]\d{3}(?:\.\d{1,2})?|10000(?:\.0{1,2})?)$/,
    {
      message:
        'Bill amount must be between 5.00 and 10000.00 EGP with at most 2 decimal places',
    },
  )
  billAmount!: string;

  @IsObject()
  customerInput!: CustomerInput;

  @IsOptional()
  @IsUUID()
  customerAccountId?: string;
}