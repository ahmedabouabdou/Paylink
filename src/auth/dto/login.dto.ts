
import { IsString, Matches, MinLength, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class LoginDto {
  @ApiProperty({
    description: 'Account phone number',
    example: '+201012345678',
    pattern: '^\\+?[0-9]{8,15}$',
  })
  @IsString()
  @Matches(/^\+?[0-9]{8,15}$/)
  phone!: string;

  @ApiProperty({
    description: 'Account password',
    minLength: 8,
    maxLength: 72,
    example: 'SecurePassword123',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;
}
