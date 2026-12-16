
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class RegisterDto {
  @ApiProperty({
    description: 'Full name of the account owner',
    minLength: 2,
    maxLength: 120,
    example: 'Ahmed Ibrahim',
  })
  @IsString()
  @Length(2, 120)
  fullName!: string;

  @ApiProperty({
    description: 'Account phone number',
    example: '+201012345678',
    pattern: '^\\+?[0-9]{8,15}$',
  })
  @IsString()
  @Matches(/^\+?[0-9]{8,15}$/, {
    message: 'Enter a valid phone number',
  })
  phone!: string;

  @ApiPropertyOptional({
    description: 'Account email address',
    example: 'ahmed@example.com',
  })
  @IsOptional()
  @IsEmail()
  email?: string;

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
