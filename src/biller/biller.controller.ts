
import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Patch,
  UseGuards,
} from "@nestjs/common";
import { UpsertBillerIntegrationDto } from "./dto/upsert-biller-integration.dto";
import { BillerService } from "./biller.service";
import { CreateBillerDto } from "./dto/create-biller.dto";
import { UpdateBillerDto } from "./dto/update-biller.dto";
import { CreateBillerServiceDto } from "./dto/create-biller-service.dto";
import { UpdateBillerServiceDto } from "./dto/update-biller-service.dto";
import { CreateInputFieldDto } from "./dto/create-input-field.dto";

import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { BillerAdminGuard } from "./guards/biller-admin.guard";

@Controller("billers")
export class BillerController {
  constructor(private readonly billerService: BillerService) {}

  // CUSTOMER: View billers
  @Get()
  getAllBillers() {
    return this.billerService.getAllBillers();
  }

  // CUSTOMER: View biller services
  @Get(":billerId/services")
  getBillerServices(@Param("billerId") billerId: string) {
    return this.billerService.getBillerServices(billerId);
  }

  // CUSTOMER: View service input fields
  @Get(":billerId/services/:serviceId/input-fields")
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
  createBiller(@Body() dto: CreateBillerDto) {
    return this.billerService.createBiller(dto);
  }

  // ADMIN: Update biller
  @Patch(":billerId")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  updateBiller(
    @Param("billerId") billerId: string,
    @Body() dto: UpdateBillerDto,
  ) {
    return this.billerService.updateBiller(billerId, dto);
  }

  // ADMIN: Deactivate biller
  @Patch(":billerId/deactivate")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  deactivateBiller(@Param("billerId") billerId: string) {
    return this.billerService.deactivateBiller(billerId);
  }

  // ADMIN: Create service
  @Post(":billerId/services")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  createBillerService(
    @Param("billerId") billerId: string,
    @Body() dto: CreateBillerServiceDto,
  ) {
    return this.billerService.createBillerService(billerId, dto);
  }

  // ADMIN: Update service
  @Patch(":billerId/services/:serviceId")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  updateBillerService(
    @Param("billerId") billerId: string,
    @Param("serviceId") serviceId: string,
    @Body() dto: UpdateBillerServiceDto,
  ) {
    return this.billerService.updateBillerService(
      billerId,
      serviceId,
      dto,
    );
  }

  // ADMIN: Deactivate service
  @Patch(":billerId/services/:serviceId/deactivate")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  deactivateBillerService(
    @Param("billerId") billerId: string,
    @Param("serviceId") serviceId: string,
  ) {
    return this.billerService.deactivateBillerService(
      billerId,
      serviceId,
    );
  }

  // ADMIN: Create service input field
  @Post(":billerId/services/:serviceId/input-fields")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  createInputField(
    @Param("billerId") billerId: string,
    @Param("serviceId") serviceId: string,
    @Body() dto: CreateInputFieldDto,
  ) {
    return this.billerService.createInputField(
      billerId,
      serviceId,
      dto,
    );
  }
    // ADMIN: Configure biller integration
  @Patch(":billerId/integration")
  @UseGuards(JwtAuthGuard, BillerAdminGuard)
  upsertBillerIntegration(
    @Param("billerId") billerId: string,
    @Body() dto: UpsertBillerIntegrationDto,
  ) {
    return this.billerService.upsertBillerIntegration(billerId, dto);
  }
}
