import { Body, Controller, HttpCode, Post } from '@nestjs/common';

import { TopUpNetCallbackDto } from './dto/topupnet-callback.dto';
import { TopUpNetCallbackService } from './topupnet-callback.service';

@Controller('callbacks')
export class CallbackController {
    constructor(private readonly callbackService: TopUpNetCallbackService) { }

    @Post('topupnet')
    @HttpCode(200)
    receive(@Body() dto: TopUpNetCallbackDto) {
        return this.callbackService.handle(dto);
    }
}