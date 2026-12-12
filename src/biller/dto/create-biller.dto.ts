import {
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateBillerDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(12)
  category!: string;
}