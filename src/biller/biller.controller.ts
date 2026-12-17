
import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Patch,
  UseGuards,
  Req,
} from "@nestjs/common";

import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiParam,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
} from "@nestjs/swagger";

import { UpsertBillerIntegrationDto } from "./dto/upsert-biller-integration.dto";
import { BillerService } from "./biller.service";
import { CreateBillerDto } from "./dto/create-biller.dto";
import { UpdateBillerDto } from "./dto/update-biller.dto";
import { CreateBillerServiceDto } from "./dto/create-biller-service.dto";
import { UpdateBillerServiceDto } from "./dto/update-biller-service.dto";
import { CreateInputFieldDto } from "./dto/create-input-field.dto";

import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { BillerAdminGuard } from "./guards/biller-admin.guard";

interface AuthenticatedRequest {
  user: {
    sub: string;
    role?: string;
  };
}

@ApiTags("Billers")
@Controller("billers")
export class BillerController {
  constructor(
    private readonly billerService: BillerService,
  ) {}

  // CUSTOMER: View active billers
  @Get()
  @ApiOperation({ summary: "Get all active billers" })
  @ApiOkResponse({
    description: "List of billers returned successfully",
  })
  getAllBillers() {
    return this.billerService.getAllBillers();
  }

  // CUSTOMER: View biller services
  @Get(":billerId/services")
  @ApiOperation({ summary: "Get services for a biller" })
  @ApiParam({ name: "billerId", description: "Biller UUID" })
  @ApiOkResponse({
    description: "Biller services returned successfully",
  })
  @ApiNotFoundResponse({ description: "Biller not found" })
  getBillerServices(
    @Param("billerId") billerId: string,
  ) {
    return this.billerService.getBillerServices(billerId);
  }

  // CUSTOMER: View service input fields
  @Get(":billerId/services/:serviceId/input-fields")
  @ApiOperation({
    summary: "Get input fields for a biller service",
  })
  @ApiParam({ name: "billerId", description: "Biller UUID" })
  @ApiParam({ name: "serviceId", description: "Service UUID" })
  @ApiOkResponse({
    description: "Input fields returned successfully",
  })
  @ApiNotFoundResponse({
    description: "Biller or service not found",
  })
  getServiceInputFields(
    @Param("billerId") billerId: string,
    @Param("serviceId") serviceId: string,
  ) {
    return this.billerService.getServiceInputFields(
      billerId,
      serviceId,
    );
  }

  // ADMIN: Create biller
  @Post()
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({ summary: "Create a biller (Admin only)" })
  @ApiCreatedResponse({
    description: "Biller created successfully",
  })
  @ApiBadRequestResponse({
    description: "Invalid biller data",
  })
  @ApiUnauthorizedResponse({
    description: "Missing or invalid JWT",
  })
  @ApiForbiddenResponse({
    description: "Admin access required",
  })
  createBiller(
    @Body() dto: CreateBillerDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.billerService.createBiller(
      dto,
      request.user.sub,
    );
  }

  // ADMIN: Update biller
  @Patch(":billerId")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({ summary: "Update a biller (Admin only)" })
  @ApiParam({ name: "billerId", description: "Biller UUID" })
  @ApiOkResponse({
    description: "Biller updated successfully",
  })
  @ApiBadRequestResponse({
    description: "Invalid biller data",
  })
  @ApiUnauthorizedResponse({
    description: "Missing or invalid JWT",
  })
  @ApiForbiddenResponse({
    description: "Admin access required",
  })
  @ApiNotFoundResponse({
    description: "Biller not found",
  })
  updateBiller(
    @Param("billerId") billerId: string,
    @Body() dto: UpdateBillerDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.billerService.updateBiller(
      billerId,
      dto,
      request.user.sub,
    );
  }

  // ADMIN: Deactivate biller
  @Patch(":billerId/deactivate")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Deactivate a biller (Admin only)",
  })
  @ApiParam({ name: "billerId", description: "Biller UUID" })
  @ApiOkResponse({
    description: "Biller deactivated successfully",
  })
  @ApiUnauthorizedResponse({
    description: "Missing or invalid JWT",
  })
  @ApiForbiddenResponse({
    description: "Admin access required",
  })
  @ApiNotFoundResponse({
    description: "Biller not found",
  })
  deactivateBiller(
    @Param("billerId") billerId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.billerService.deactivateBiller(
      billerId,
      request.user.sub,
    );
  }

  // ADMIN: Create service
  @Post(":billerId/services")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Create a service for a biller (Admin only)",
  })
  @ApiParam({ name: "billerId", description: "Biller UUID" })
  @ApiCreatedResponse({
    description: "Biller service created successfully",
  })
  @ApiBadRequestResponse({
    description: "Invalid service data",
  })
  @ApiUnauthorizedResponse({
    description: "Missing or invalid JWT",
  })
  @ApiForbiddenResponse({
    description: "Admin access required",
  })
  @ApiNotFoundResponse({
    description: "Biller not found",
  })
  createBillerService(
    @Param("billerId") billerId: string,
    @Body() dto: CreateBillerServiceDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.billerService.createBillerService(
      billerId,
      dto,
      request.user.sub,
    );
  }

  // ADMIN: Update service
  @Patch(":billerId/services/:serviceId")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Update a biller service (Admin only)",
  })
  @ApiParam({ name: "billerId", description: "Biller UUID" })
  @ApiParam({ name: "serviceId", description: "Service UUID" })
  @ApiOkResponse({
    description: "Biller service updated successfully",
  })
  @ApiBadRequestResponse({
    description: "Invalid service data",
  })
  @ApiUnauthorizedResponse({
    description: "Missing or invalid JWT",
  })
  @ApiForbiddenResponse({
    description: "Admin access required",
  })
  @ApiNotFoundResponse({
    description: "Biller or service not found",
  })
  updateBillerService(
  @Param("billerId") billerId: string,
  @Param("serviceId") serviceId: string,
  @Body() dto: UpdateBillerServiceDto,
  @Req() request: AuthenticatedRequest,
) {
  return this.billerService.updateBillerService(
    billerId,
    serviceId,
    dto,
    request.user.sub,
  );
}

  // ADMIN: Deactivate service
  @Patch(":billerId/services/:serviceId/deactivate")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Deactivate a biller service (Admin only)",
  })
  @ApiParam({ name: "billerId", description: "Biller UUID" })
  @ApiParam({ name: "serviceId", description: "Service UUID" })
  @ApiOkResponse({
    description: "Biller service deactivated successfully",
  })
  @ApiUnauthorizedResponse({
    description: "Missing or invalid JWT",
  })
  @ApiForbiddenResponse({
    description: "Admin access required",
  })
  @ApiNotFoundResponse({
    description: "Biller or service not found",
  })
  deactivateBillerService(
  @Param("billerId") billerId: string,
  @Param("serviceId") serviceId: string,
  @Req() request: AuthenticatedRequest,
) {
  return this.billerService.deactivateBillerService(
    billerId,
    serviceId,
    request.user.sub,
  );
}

  // ADMIN: Create service input field
  @Post(":billerId/services/:serviceId/input-fields")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Create an input field for a service (Admin only)",
  })
  @ApiParam({ name: "billerId", description: "Biller UUID" })
  @ApiParam({ name: "serviceId", description: "Service UUID" })
  @ApiCreatedResponse({
    description: "Input field created successfully",
  })
  @ApiBadRequestResponse({
    description: "Invalid input field data",
  })
  @ApiUnauthorizedResponse({
    description: "Missing or invalid JWT",
  })
  @ApiForbiddenResponse({
    description: "Admin access required",
  })
  @ApiNotFoundResponse({
    description: "Biller or service not found",
  })
 createInputField(
  @Param("billerId") billerId: string,
  @Param("serviceId") serviceId: string,
  @Body() dto: CreateInputFieldDto,
  @Req() request: AuthenticatedRequest,
) {
  return this.billerService.createInputField(
    billerId,
    serviceId,
    dto,
    request.user.sub,
  );
}
  // ADMIN: Configure biller integration
  @Patch(":billerId/integration")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Configure a biller integration (Admin only)",
  })
  @ApiParam({ name: "billerId", description: "Biller UUID" })
  @ApiOkResponse({
    description: "Biller integration configured successfully",
  })
  @ApiBadRequestResponse({
    description: "Invalid integration data",
  })
  @ApiUnauthorizedResponse({
    description: "Missing or invalid JWT",
  })
  @ApiForbiddenResponse({
    description: "Admin access required",
  })
  @ApiNotFoundResponse({
    description: "Biller not found",
  })
 upsertBillerIntegration(
  @Param("billerId") billerId: string,
  @Body() dto: UpsertBillerIntegrationDto,
  @Req() request: AuthenticatedRequest,
) {
  return this.billerService.upsertBillerIntegration(
    billerId,
    dto,
    request.user.sub,
  );
}
}
