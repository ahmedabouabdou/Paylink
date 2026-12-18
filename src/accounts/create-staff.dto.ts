import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

import { RegisterDto } from '../auth/dto/register.dto';

export const STAFF_ROLES = ['AGENT', 'SUPPORT', 'ADMIN'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export class CreateStaffDto extends RegisterDto {
  @ApiProperty({ enum: STAFF_ROLES, example: 'AGENT' })
  @IsIn(STAFF_ROLES)
  role!: StaffRole;
}
