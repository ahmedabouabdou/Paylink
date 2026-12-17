import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
   Req,
} from "@nestjs/common";

import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiParam,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";

import { AuthService } from "./auth.service";
import { RegisterDto } from "./dto/register.dto";
import { LoginDto } from "./dto/login.dto";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { BillerAdminGuard } from "../biller/guards/biller-admin.guard";

@ApiTags("Authentication")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("register")
  @ApiOperation({ summary: "Register a new account" })
  @ApiCreatedResponse({ description: "Account registered successfully" })
  @ApiBadRequestResponse({ description: "Invalid registration data" })
  @ApiConflictResponse({ description: "Account already exists" })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post("login")
  @ApiOperation({ summary: "Log in to an account" })
  @ApiOkResponse({
    description: "Login successful; returns authentication data",
  })
  @ApiBadRequestResponse({ description: "Invalid login data" })
  @ApiUnauthorizedResponse({ description: "Invalid credentials" })
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Patch("customers/:customerId/verify")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({ summary: "Upgrade a customer to verified (Admin only)" })
  @ApiParam({ name: "customerId", description: "Customer UUID" })
  @ApiOkResponse({
    description: "Customer verification upgraded successfully",
  })
  @ApiUnauthorizedResponse({ description: "Missing or invalid JWT" })
  @ApiForbiddenResponse({ description: "Admin access required" })
  @ApiNotFoundResponse({ description: "Customer not found" })
  verifyCustomer(
  @Param("customerId", new ParseUUIDPipe()) customerId: string,
  @Req() request: { user: { sub: string } },
) {
  return this.authService.verifyCustomer(
    customerId,
    request.user.sub,
  );
}
}