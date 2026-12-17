
import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';

export class AccountActionDto {
  @ApiProperty({
    description: 'Reason for blocking or unblocking the account',
    example: 'Account flagged for suspicious activity',
  })
  @IsString()
  @Length(5, 255)
  reason!: string;
}
