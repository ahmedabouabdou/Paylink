import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from "@nestjs/common";
import { DataSource } from "typeorm";

import { CreateBillerDto } from "./dto/create-biller.dto";
import { UpdateBillerDto } from "./dto/update-biller.dto";
import { CreateBillerServiceDto } from "./dto/create-biller-service.dto";
import { UpdateBillerServiceDto } from "./dto/update-biller-service.dto";

@Injectable()
export class BillerService {
  constructor(private readonly dataSource: DataSource) {}

  // CUSTOMER: Get all active billers
  async getAllBillers() {
    return this.dataSource.query(`
      SELECT id, code, name, category
      FROM billers
      WHERE active = TRUE
      ORDER BY name ASC
    `);
  }

  // CUSTOMER: Get active services of a biller
  async getBillerServices(billerId: string) {
    const billers = await this.dataSource.query(
      `SELECT id FROM billers
       WHERE id = $1 AND active = TRUE`,
      [billerId],
    );

    if (billers.length === 0) {
      throw new NotFoundException("Biller not found");
    }

    return this.dataSource.query(
      `SELECT id, biller_id, name, min_amount, max_amount
       FROM biller_services
       WHERE biller_id = $1 AND active = TRUE
       ORDER BY name ASC`,
      [billerId],
    );
  }

  // CUSTOMER: Get required input fields
  async getServiceInputFields(billerId: string, serviceId: string) {
    const services = await this.dataSource.query(
      `SELECT bs.id
       FROM biller_services bs
       INNER JOIN billers b ON b.id = bs.biller_id
       WHERE bs.id = $1
         AND bs.biller_id = $2
         AND bs.active = TRUE
         AND b.active = TRUE`,
      [serviceId, billerId],
    );

    if (services.length === 0) {
      throw new NotFoundException("Service not found");
    }

    return this.dataSource.query(
      `SELECT id, name, label, pattern, required
       FROM input_fields
       WHERE service_id = $1
       ORDER BY name ASC`,
      [serviceId],
    );
  }

  // ADMIN: Create biller
  async createBiller(dto: CreateBillerDto) {
    try {
      return await this.dataSource.query(
        `INSERT INTO billers (code, name, category, active)
         VALUES ($1, $2, $3, TRUE)
         RETURNING id, code, name, category, active`,
        [dto.code, dto.name, dto.category],
      );
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new ConflictException("Biller code already exists");
      }
      throw error;
    }
  }

  // ADMIN: Update biller
  async updateBiller(id: string, dto: UpdateBillerDto) {
    const fields = Object.entries(dto).filter(
      ([, value]) => value !== undefined,
    );

    if (fields.length === 0) {
      throw new BadRequestException("At least one field is required");
    }

    const allowedFields: Record<string, string> = {
      code: "code",
      name: "name",
      category: "category",
    };

    const setClause = fields
      .map(([key], index) => `${allowedFields[key]} = $${index + 2}`)
      .join(", ");

    const values = fields.map(([, value]) => value);

    try {
      const result = await this.dataSource.query(
        `UPDATE billers
         SET ${setClause}
         WHERE id = $1
         RETURNING id, code, name, category, active`,
        [id, ...values],
      );

      if (result.length === 0) {
        throw new NotFoundException("Biller not found");
      }

      return result;
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new ConflictException("Biller code already exists");
      }
      throw error;
    }
  }

  // ADMIN: Deactivate biller
  async deactivateBiller(id: string) {
    const result = await this.dataSource.query(
      `UPDATE billers
       SET active = FALSE
       WHERE id = $1
       RETURNING id, code, name, active`,
      [id],
    );

    if (result.length === 0) {
      throw new NotFoundException("Biller not found");
    }

    return result;
  }

  // ADMIN: Create service
  async createBillerService(billerId: string, dto: CreateBillerServiceDto) {
    if (dto.minAmount > dto.maxAmount) {
      throw new BadRequestException(
        "Minimum amount cannot exceed maximum amount",
      );
    }

    const billers = await this.dataSource.query(
      `SELECT id FROM billers WHERE id = $1`,
      [billerId],
    );

    if (billers.length === 0) {
      throw new NotFoundException("Biller not found");
    }

    return this.dataSource.query(
      `INSERT INTO biller_services
       (biller_id, name, min_amount, max_amount, active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING id, biller_id, name, min_amount, max_amount, active`,
      [billerId, dto.name, dto.minAmount, dto.maxAmount],
    );
  }

  // ADMIN: Update service
  async updateBillerService(
    billerId: string,
    serviceId: string,
    dto: UpdateBillerServiceDto,
  ) {
    const services = await this.dataSource.query(
      `SELECT id, min_amount, max_amount
       FROM biller_services
       WHERE id = $1 AND biller_id = $2`,
      [serviceId, billerId],
    );

    if (services.length === 0) {
      throw new NotFoundException("Service not found");
    }

    const fields = Object.entries(dto).filter(
      ([, value]) => value !== undefined,
    );

    if (fields.length === 0) {
      throw new BadRequestException("At least one field is required");
    }

    const current = services[0];

    const newMin = dto.minAmount ?? Number(current.min_amount);

    const newMax = dto.maxAmount ?? Number(current.max_amount);

    if (newMin > newMax) {
      throw new BadRequestException(
        "Minimum amount cannot exceed maximum amount",
      );
    }

    const allowedFields: Record<string, string> = {
      name: "name",
      minAmount: "min_amount",
      maxAmount: "max_amount",
    };

    const setClause = fields
      .map(([key], index) => `${allowedFields[key]} = $${index + 3}`)
      .join(", ");

    const values = fields.map(([, value]) => value);

    return this.dataSource.query(
      `UPDATE biller_services
       SET ${setClause}
       WHERE id = $1 AND biller_id = $2
       RETURNING id, biller_id, name, min_amount, max_amount, active`,
      [serviceId, billerId, ...values],
    );
  }

  // ADMIN: Deactivate service
  async deactivateBillerService(billerId: string, serviceId: string) {
    const result = await this.dataSource.query(
      `UPDATE biller_services
       SET active = FALSE
       WHERE id = $1 AND biller_id = $2
       RETURNING id, biller_id, name, active`,
      [serviceId, billerId],
    );

    if (result.length === 0) {
      throw new NotFoundException("Service not found");
    }

    return result;
  }
}
