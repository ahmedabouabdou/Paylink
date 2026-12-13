
import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PaymentService } from './payment.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { BillInquiryDto } from './dto/bill-inquiry.dto';
import { BillInquiryService } from './bill-inquiry.service';

type AuthenticatedRequest = {
  user: {
    sub: string;
    role: string;
  };
};

@Controller('payments')
@UseGuards(JwtAuthGuard)
export class PaymentController {
  constructor(
    private readonly paymentService: PaymentService,
    private readonly billInquiryService: BillInquiryService,
  ) { }


  @Post('inquiry')
  inquire(
    @Req() request: AuthenticatedRequest,
    @Body() dto: BillInquiryDto,
  ) {
    if (!['CUSTOMER', 'AGENT'].includes(request.user.role)) {
      throw new BadRequestException(
        'Only customers and agents can inquire about bills',
      );
    }

    return this.billInquiryService.inquire(dto);
  }
  
  @Post()
  createPayment(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreatePaymentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (
      !idempotencyKey ||
      !idempotencyKey.trim() ||
      idempotencyKey.trim().length > 150
    ) {
      throw new BadRequestException(
        'A valid Idempotency-Key header is required (maximum 150 characters)',
      );
    }

    if (!['CUSTOMER', 'AGENT'].includes(request.user.role)) {
      throw new BadRequestException(
        'Only customers and agents can create payments',
      );
    }

    return this.paymentService.createPayment(
      {
        accountId: request.user.sub,
        role: request.user.role,
      },
      dto,
      idempotencyKey.trim(),
    );
  }
}
