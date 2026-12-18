
import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Post,
  Req,
  UseGuards,
  Get,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
} from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PaymentService } from './payment.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { BillInquiryDto } from './dto/bill-inquiry.dto';
import { BillInquiryService } from './bill-inquiry.service';
import { PaymentSupportGuard } from './guards/payment-support.guard';

type AuthenticatedRequest = {
  user: {
    sub: string;
    role: string;
  };
};

@ApiTags('Payments')
@ApiBearerAuth('JWT-auth')
@Controller('payments')
@UseGuards(JwtAuthGuard)
export class PaymentController {
  constructor(
    private readonly paymentService: PaymentService,
    private readonly billInquiryService: BillInquiryService,
  ) {}

  @Post('inquiry')
  @ApiOperation({ summary: 'Inquire about a bill' })
  @ApiCreatedResponse({ description: 'Bill inquiry processed successfully' })
  @ApiBadRequestResponse({
    description: 'Invalid request or unsupported account role',
  })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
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
  @ApiOperation({ summary: 'Create a payment' })
  @ApiHeader({
    name: 'idempotency-key',
    required: true,
    description: 'Unique key to prevent duplicate payment requests (maximum 150 characters)',
  })
  @ApiCreatedResponse({ description: 'Payment created successfully' })
  @ApiBadRequestResponse({
    description: 'Invalid payment data, missing idempotency key, or unsupported role',
  })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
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

  @Get('reference/:reference')
  @UseGuards(PaymentSupportGuard)
  @ApiOperation({
    summary: 'Search payment by reference and view full history (Support/Admin)',
  })
  @ApiParam({
    name: 'reference',
    description: 'Unique PayLink payment reference',
  })
  @ApiOkResponse({
    description: 'Payment details, status history and ledger entries',
  })
  @ApiUnauthorizedResponse({
    description: 'Missing token or inactive account',
  })
  @ApiForbiddenResponse({
    description: 'Support or admin access required',
  })
  @ApiNotFoundResponse({
    description: 'Payment not found',
  })
  @ApiBadRequestResponse({
    description: 'Invalid payment reference',
  })
  findPaymentByReference(
    @Param('reference') reference: string,
  ) {
    return this.paymentService.findPaymentByReference(reference);
  }

  @Get()
  @ApiOperation({ summary: 'List my 50 most recent payments' })
  @ApiOkResponse({ description: 'Payments made by or for the account' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
  listPayments(@Req() request: AuthenticatedRequest) {
    return this.paymentService.listOwnPayments(request.user.sub);
  }

  @Get(':paymentId')
  @ApiOperation({ summary: 'Get the current status of one of my payments' })
  @ApiParam({ name: 'paymentId', description: 'Payment UUID' })
  @ApiOkResponse({ description: 'Payment status' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
  @ApiNotFoundResponse({ description: 'Payment not found' })
  getPayment(
    @Req() request: AuthenticatedRequest,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
  ) {
    return this.paymentService.listOwnPayments(request.user.sub, paymentId);
  }
}
