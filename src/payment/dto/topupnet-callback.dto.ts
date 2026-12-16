import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class TopUpNetCallbackDto {
    @IsString()
    @IsNotEmpty()
    @MaxLength(120)
    reference!: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    paymentReference!: string;

    @IsIn(['SUCCESS', 'FAILED'])
    status!: 'SUCCESS' | 'FAILED';
}