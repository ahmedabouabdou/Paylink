
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';

import { returningRows } from '../database/returning-rows';
import { DataSource, EntityManager } from 'typeorm';

import { BillerAdapterFactory } from '../integration/services/biller-adapter.factory';
import { UpsertBillerIntegrationDto } from './dto/upsert-biller-integration.dto';
import { CreateBillerDto } from './dto/create-biller.dto';
import { UpdateBillerDto } from './dto/update-biller.dto';
import { CreateBillerServiceDto } from './dto/create-biller-service.dto';
import { UpdateBillerServiceDto } from './dto/update-biller-service.dto';
import { CreateInputFieldDto } from './dto/create-input-field.dto';

@Injectable()
export class BillerService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly adapterFactory: BillerAdapterFactory,
  ) {}

  // ==================================================
  // REUSABLE ADMIN AUDIT METHOD
  // ==================================================

  private async writeAdminAudit(
    manager: EntityManager,
    actorId: string,
    action: string,
    entityType: string,
    entityId: string,
    reason: string,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    await manager.query(
      `
      INSERT INTO audit_log (
        actor_account_id,
        action,
        entity_type,
        entity_id,
        reason,
        metadata
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb)
      `,
      [
        actorId,
        action,
        entityType,
        entityId,
        reason,
        JSON.stringify(metadata),
      ],
    );
  }

  // ==================================================
  // CUSTOMER: GET ALL ACTIVE BILLERS
  // ==================================================

  async getAllBillers() {
    return this.dataSource.query(`
      SELECT id, code, name, category
      FROM billers
      WHERE active = TRUE
      ORDER BY name ASC
    `);
  }

  // ==================================================
  // CUSTOMER: GET ACTIVE SERVICES
  // ==================================================

  async getBillerServices(billerId: string) {
    const billers = await this.dataSource.query(
      `
      SELECT id
      FROM billers
      WHERE id = $1 AND active = TRUE
      `,
      [billerId],
    );

    if (billers.length === 0) {
      throw new NotFoundException('Biller not found');
    }

    return this.dataSource.query(
      `
      SELECT id, biller_id, name, min_amount, max_amount
      FROM biller_services
      WHERE biller_id = $1 AND active = TRUE
      ORDER BY name ASC
      `,
      [billerId],
    );
  }

  // ==================================================
  // CUSTOMER: GET SERVICE INPUT FIELDS
  // ==================================================

  async getServiceInputFields(
    billerId: string,
    serviceId: string,
  ) {
    const services = await this.dataSource.query(
      `
      SELECT bs.id
      FROM biller_services bs
      INNER JOIN billers b ON b.id = bs.biller_id
      WHERE bs.id = $1
        AND bs.biller_id = $2
        AND bs.active = TRUE
        AND b.active = TRUE
      `,
      [serviceId, billerId],
    );

    if (services.length === 0) {
      throw new NotFoundException('Service not found');
    }

    return this.dataSource.query(
      `
      SELECT id, name, label, pattern, required
      FROM input_fields
      WHERE service_id = $1
      ORDER BY name ASC
      `,
      [serviceId],
    );
  }

  // ==================================================
  // ADMIN: CREATE BILLER
  // ==================================================

  async createBiller(
    dto: CreateBillerDto,
    actorId: string,
  ) {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const result = await manager.query(
          `
          INSERT INTO billers (
            code, name, category, active
          )
          VALUES ($1, $2, $3, TRUE)
          RETURNING id, code, name, category, active
          `,
          [dto.code, dto.name, dto.category],
        );

        const biller = result[0];

        await this.writeAdminAudit(
          manager,
          actorId,
          'BILLER_CREATED',
          'BILLER',
          biller.id,
          'Biller created by administrator',
          {
            code: biller.code,
            name: biller.name,
            category: biller.category,
          },
        );

        return result;
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Biller code already exists');
      }

      throw error;
    }
  }

  // ==================================================
  // ADMIN: UPDATE BILLER
  // ==================================================

  async updateBiller(
    id: string,
    dto: UpdateBillerDto,
    actorId: string,
  ) {
    const fields = Object.entries(dto).filter(
      ([, value]) => value !== undefined,
    );

    if (fields.length === 0) {
      throw new BadRequestException(
        'At least one field is required',
      );
    }

    const allowedFields: Record<string, string> = {
      code: 'code',
      name: 'name',
      category: 'category',
    };

    if (fields.some(([key]) => !allowedFields[key])) {
      throw new BadRequestException('Invalid update field');
    }

    const setClause = fields
      .map(([key], index) => `${allowedFields[key]} = $${index + 2}`)
      .join(', ');

    const values = fields.map(([, value]) => value);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const existingRows = await manager.query(
          `
          SELECT id, code, name, category, active
          FROM billers
          WHERE id = $1
          FOR UPDATE
          `,
          [id],
        );

        if (existingRows.length === 0) {
          throw new NotFoundException('Biller not found');
        }

        const result = returningRows<{ [key: string]: unknown }>(await manager.query(
          `
          UPDATE billers
          SET ${setClause}
          WHERE id = $1
          RETURNING id, code, name, category, active
          `,
          [id, ...values],
        ));

        const updatedBiller = result[0];

        await this.writeAdminAudit(
          manager,
          actorId,
          'BILLER_UPDATED',
          'BILLER',
          id,
          'Biller details updated by administrator',
          {
            before: existingRows[0],
            after: updatedBiller,
          },
        );

        return result;
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Biller code already exists');
      }

      throw error;
    }
  }

  // ==================================================
  // ADMIN: DEACTIVATE BILLER
  // ==================================================

  async deactivateBiller(
    id: string,
    actorId: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const existingRows = await manager.query(
        `
        SELECT id, code, name, active
        FROM billers
        WHERE id = $1
        FOR UPDATE
        `,
        [id],
      );

      if (existingRows.length === 0) {
        throw new NotFoundException('Biller not found');
      }

      const biller = existingRows[0];

      if (!biller.active) {
        return existingRows;
      }

      const result = returningRows<{ [key: string]: unknown }>(await manager.query(
        `
        UPDATE billers
        SET active = FALSE
        WHERE id = $1
        RETURNING id, code, name, active
        `,
        [id],
      ));

      await this.writeAdminAudit(
        manager,
        actorId,
        'BILLER_DEACTIVATED',
        'BILLER',
        id,
        'Biller deactivated by administrator',
        {
          before: biller,
          after: result[0],
        },
      );

      return result;
    });
  }

  // ==================================================
  // ADMIN: CREATE BILLER SERVICE
  // ==================================================

  async createBillerService(
    billerId: string,
    dto: CreateBillerServiceDto,
    actorId: string,
  ) {
    if (
      !Number.isFinite(dto.minAmount) ||
      !Number.isFinite(dto.maxAmount) ||
      dto.minAmount < 0 ||
      dto.maxAmount < dto.minAmount
    ) {
      throw new BadRequestException(
        'Invalid service amount limits',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const billers = await manager.query(
        `
        SELECT id
        FROM billers
        WHERE id = $1
        FOR UPDATE
        `,
        [billerId],
      );

      if (billers.length === 0) {
        throw new NotFoundException('Biller not found');
      }

      const result = await manager.query(
        `
        INSERT INTO biller_services (
          biller_id,
          name,
          min_amount,
          max_amount,
          active
        )
        VALUES ($1, $2, $3, $4, TRUE)
        RETURNING
          id,
          biller_id,
          name,
          min_amount,
          max_amount,
          active
        `,
        [
          billerId,
          dto.name,
          dto.minAmount,
          dto.maxAmount,
        ],
      );

      const service = result[0];

      await this.writeAdminAudit(
        manager,
        actorId,
        'BILLER_SERVICE_CREATED',
        'BILLER_SERVICE',
        service.id,
        'Biller service created by administrator',
        {
          billerId,
          name: service.name,
          minAmount: service.min_amount,
          maxAmount: service.max_amount,
        },
      );

      return result;
    });
  }

  // ==================================================
  // ADMIN: UPDATE BILLER SERVICE
  // ==================================================

  async updateBillerService(
    billerId: string,
    serviceId: string,
    dto: UpdateBillerServiceDto,
    actorId: string,
  ) {
    const fields = Object.entries(dto).filter(
      ([, value]) => value !== undefined,
    );

    if (fields.length === 0) {
      throw new BadRequestException(
        'At least one field is required',
      );
    }

    const allowedFields: Record<string, string> = {
      name: 'name',
      minAmount: 'min_amount',
      maxAmount: 'max_amount',
    };

    if (fields.some(([key]) => !allowedFields[key])) {
      throw new BadRequestException('Invalid update field');
    }

    return this.dataSource.transaction(async (manager) => {
      const services = await manager.query(
        `
        SELECT id, biller_id, name, min_amount, max_amount, active
        FROM biller_services
        WHERE id = $1 AND biller_id = $2
        FOR UPDATE
        `,
        [serviceId, billerId],
      );

      if (services.length === 0) {
        throw new NotFoundException('Service not found');
      }

      const current = services[0];

      const newMin = dto.minAmount ?? Number(current.min_amount);
      const newMax = dto.maxAmount ?? Number(current.max_amount);

      if (
        !Number.isFinite(newMin) ||
        !Number.isFinite(newMax) ||
        newMin < 0 ||
        newMin > newMax
      ) {
        throw new BadRequestException(
          'Minimum amount cannot exceed maximum amount',
        );
      }

      const setClause = fields
        .map(([key], index) => `${allowedFields[key]} = $${index + 3}`)
        .join(', ');

      const values = fields.map(([, value]) => value);

      const result = returningRows<{ [key: string]: unknown }>(await manager.query(
        `
        UPDATE biller_services
        SET ${setClause}
        WHERE id = $1 AND biller_id = $2
        RETURNING
          id,
          biller_id,
          name,
          min_amount,
          max_amount,
          active
        `,
        [serviceId, billerId, ...values],
      ));

      const updatedService = result[0];

      await this.writeAdminAudit(
        manager,
        actorId,
        'BILLER_SERVICE_UPDATED',
        'BILLER_SERVICE',
        serviceId,
        'Biller service updated by administrator',
        {
          before: current,
          after: updatedService,
        },
      );

      return result;
    });
  }

  // ==================================================
  // ADMIN: DEACTIVATE BILLER SERVICE
  // ==================================================

  async deactivateBillerService(
    billerId: string,
    serviceId: string,
    actorId: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const existingRows = await manager.query(
        `
        SELECT id, biller_id, name, active
        FROM biller_services
        WHERE id = $1 AND biller_id = $2
        FOR UPDATE
        `,
        [serviceId, billerId],
      );

      if (existingRows.length === 0) {
        throw new NotFoundException('Service not found');
      }

      const service = existingRows[0];

      if (!service.active) {
        return existingRows;
      }

      const result = returningRows<{ [key: string]: unknown }>(await manager.query(
        `
        UPDATE biller_services
        SET active = FALSE
        WHERE id = $1 AND biller_id = $2
        RETURNING id, biller_id, name, active
        `,
        [serviceId, billerId],
      ));

      await this.writeAdminAudit(
        manager,
        actorId,
        'BILLER_SERVICE_DEACTIVATED',
        'BILLER_SERVICE',
        serviceId,
        'Biller service deactivated by administrator',
        {
          before: service,
          after: result[0],
        },
      );

      return result;
    });
  }

  // ==================================================
  // ADMIN: CREATE SERVICE INPUT FIELD
  // ==================================================

  async createInputField(
    billerId: string,
    serviceId: string,
    dto: CreateInputFieldDto,
    actorId: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const services = await manager.query(
        `
        SELECT bs.id
        FROM biller_services bs
        INNER JOIN billers b ON b.id = bs.biller_id
        WHERE bs.id = $1
          AND bs.biller_id = $2
          AND bs.active = TRUE
          AND b.active = TRUE
        FOR UPDATE OF bs
        `,
        [serviceId, billerId],
      );

      if (services.length === 0) {
        throw new NotFoundException('Service not found');
      }

      const result = await manager.query(
        `
        INSERT INTO input_fields (
          service_id,
          name,
          label,
          pattern,
          required
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING
          id,
          service_id,
          name,
          label,
          pattern,
          required
        `,
        [
          serviceId,
          dto.name,
          dto.label,
          dto.pattern ?? null,
          dto.required ?? true,
        ],
      );

      const inputField = result[0];

      await this.writeAdminAudit(
        manager,
        actorId,
        'BILLER_INPUT_FIELD_CREATED',
        'INPUT_FIELD',
        inputField.id,
        'Service input field created by administrator',
        {
          billerId,
          serviceId,
          name: inputField.name,
          label: inputField.label,
          required: inputField.required,
        },
      );

      return result;
    });
  }

  // ==================================================
  // ADMIN: CONFIGURE BILLER INTEGRATION
  // ==================================================

  async upsertBillerIntegration(
    billerId: string,
    dto: UpsertBillerIntegrationDto,
    actorId: string,
  ) {
    if (!this.adapterFactory.supports(dto.providerCode)) {
      throw new BadRequestException(
        `No adapter is registered for provider ${dto.providerCode}`,
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const billers = await manager.query(
        `
        SELECT id
        FROM billers
        WHERE id = $1
        FOR UPDATE
        `,
        [billerId],
      );

      if (billers.length === 0) {
        throw new NotFoundException('Biller not found');
      }

      const existingRows = await manager.query(
        `
        SELECT id, biller_id, provider_code, active
        FROM biller_integrations
        WHERE biller_id = $1
        FOR UPDATE
        `,
        [billerId],
      );

      const result = await manager.query(
        `
        INSERT INTO biller_integrations (
          biller_id,
          provider_code,
          active
        )
        VALUES ($1, $2, $3)
        ON CONFLICT (biller_id)
        DO UPDATE SET
          provider_code = EXCLUDED.provider_code,
          active = EXCLUDED.active,
          updated_at = NOW()
        RETURNING
          id,
          biller_id,
          provider_code,
          active
        `,
        [billerId, dto.providerCode.trim().toUpperCase(), dto.active],
      );

      const integration = result[0];

      await this.writeAdminAudit(
        manager,
        actorId,
        'BILLER_INTEGRATION_CONFIGURED',
        'BILLER_INTEGRATION',
        integration.id,
        'Biller integration configured by administrator',
        {
          before: existingRows[0] ?? null,
          after: integration,
        },
      );

      return result;
    });
  }
}
