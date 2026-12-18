import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { TopUpNetCallbackDto } from './dto/topupnet-callback.dto';
import { TopUpNetCallbackGuard } from './guards/topupnet-callback.guard';
import { TopUpNetCallbackService } from './topupnet-callback.service';

@ApiTags('Biller callbacks')
@Controller('callbacks')
export class CallbackController {
  constructor(private readonly callbackService: TopUpNetCallbackService) {}

  @Post('topupnet')
  @HttpCode(200)
  @UseGuards(TopUpNetCallbackGuard)
  @ApiOperation({ summary: 'Receive the final result of a TopUpNet payment' })
  @ApiHeader({ name: 'x-topupnet-token', required: true })
  @ApiOkResponse({ description: 'Applied, or ignored as a duplicate' })
  @ApiUnauthorizedResponse({ description: 'Invalid callback token' })
  @ApiNotFoundResponse({ description: 'Payment not found' })
  receive(@Body() dto: TopUpNetCallbackDto) {
    return this.callbackService.handle(dto);
  }
}
