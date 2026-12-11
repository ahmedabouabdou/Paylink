
import {
    IsEmail,
    IsOptional,
    IsString,
    Length,
    Matches,
    MaxLength,
    MinLength,
} from 'class-validator';

export class RegisterDto {
    @IsString()
    @Length(2, 120)
    fullName!: string;

    @IsString()
    @Matches(/^\+?[0-9]{8,15}$/, {
        message: 'Enter a valid phone number',
    })
    phone!: string;

    @IsOptional()
    @IsEmail()
    email?: string;

    @IsString()
    @MinLength(8)
    @MaxLength(72)
    password!: string;
}
