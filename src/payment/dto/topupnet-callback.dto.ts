import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class TopUpNetCallbackDto {
    @ApiProperty()
    @IsString()
    @IsNotEmpty()
    @MaxLength(120)
    reference!: string;

    @ApiProperty()
    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    paymentReference!: string;

    @ApiProperty({ enum: ['SUCCESS', 'FAILED'] })
    @IsIn(['SUCCESS', 'FAILED'])
    status!: 'SUCCESS' | 'FAILED';
}