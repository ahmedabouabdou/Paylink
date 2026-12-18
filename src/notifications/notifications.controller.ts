import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications')
@ApiBearerAuth('JWT-auth')
@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List my latest notifications and their delivery' })
  @ApiOkResponse({ description: 'The 50 most recent notifications' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
  list(@Req() request: { user: { sub: string } }) {
    return this.notificationsService.listForAccount(request.user.sub);
  }
}
