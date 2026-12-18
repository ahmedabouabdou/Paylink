
import {
  Controller,
  Patch,
  Param,
  Body,
  Req,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';

import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
} from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';

import { AccountSupportGuard } from './account-support.guard';
import { AccountManagementService } from './account-management.service';
import { AccountActionDto } from './account-action.dto';

interface AuthenticatedRequest {
  user: {
    sub: string;
    role: string;
  };
}

@ApiTags('Accounts')
@ApiBearerAuth('JWT-auth')
@Controller('accounts')
export class AccountsController {
  constructor(
    private readonly accountService: AccountManagementService,
  ) {}

  @Patch(':accountId/block')
  @UseGuards(JwtAuthGuard, AccountSupportGuard)
  @ApiOperation({
    summary: 'Block a customer or agent account',
  })
  @ApiParam({
    name: 'accountId',
    description: 'Account UUID',
  })
  @ApiOkResponse({
    description: 'Account blocked successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid account ID or reason',
  })
  @ApiUnauthorizedResponse({
    description: 'Missing or invalid JWT',
  })
  @ApiForbiddenResponse({
    description: 'Support or admin access required',
  })
  @ApiNotFoundResponse({
    description: 'Account not found',
  })
  blockAccount(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Body() dto: AccountActionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accountService.blockAccount(
      accountId,
      request.user.sub,
      dto.reason,
    );
  }

  @Patch(':accountId/unblock')
  @UseGuards(JwtAuthGuard, AccountSupportGuard)
  @ApiOperation({
    summary: 'Unblock a customer or agent account',
  })
  @ApiParam({
    name: 'accountId',
    description: 'Account UUID',
  })
  @ApiOkResponse({
    description: 'Account unblocked successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid account ID or reason',
  })
  @ApiUnauthorizedResponse({
    description: 'Missing or invalid JWT',
  })
  @ApiForbiddenResponse({
    description: 'Support or admin access required',
  })
  @ApiNotFoundResponse({
    description: 'Account not found',
  })
  unblockAccount(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Body() dto: AccountActionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.accountService.unblockAccount(
      accountId,
      request.user.sub,
      dto.reason,
    );
  }
}
