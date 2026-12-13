import {
    IsObject,
    IsUUID,
} from 'class-validator';

export class BillInquiryDto {
    @IsUUID()
    billerId!: string;

    @IsUUID()
    serviceId!: string;

    @IsObject()
    customerInput!: Record<string, string>;
}