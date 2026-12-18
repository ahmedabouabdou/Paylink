import {
    Injectable,
    Logger,
    BadRequestException,
    BadGatewayException,
    ConflictException,
    NotFoundException,
} from '@nestjs/common';

import { DataSource } from 'typeorm';

import { BillInquiryDto } from './dto/bill-inquiry.dto';
import {
    InputFieldRow,
    validateCustomerInput,
} from './customer-input';
import { FeeCalculatorService } from './fee-calculator.service';

import { BillerAdapterFactory } from '../integration/services/biller-adapter.factory';

type BillerServiceRow = {
    biller_id: string;
    biller_code: string;
    biller_name: string;
    biller_active: boolean;
    service_id: string;
    service_name: string;
    service_active: boolean;
    min_amount: string;
    max_amount: string;
    provider_code: string | null;
    integration_active: boolean | null;
};

function moneyToCents(amount: string): bigint {
    if (!/^\d+(\.\d{1,2})?$/.test(amount)) {
        throw new BadRequestException(
            'Invalid bill amount returned by the provider',
        );
    }

    const [whole, fraction = ''] = amount.split('.');

    return BigInt(whole) * 100n +
        BigInt(fraction.padEnd(2, '0'));
}

function centsToMoney(cents: bigint): string {
    const whole = cents / 100n;
    const fraction = (cents % 100n)
        .toString()
        .padStart(2, '0');

    return `${whole}.${fraction}`;
}

@Injectable()
export class BillInquiryService {
    private readonly logger = new Logger(BillInquiryService.name);

    constructor(
        private readonly dataSource: DataSource,
        private readonly adapterFactory: BillerAdapterFactory,
        private readonly feeCalculator: FeeCalculatorService,
    ) { }

    async inquire(dto: BillInquiryDto) {
        // 1. Verify the biller and service.
        const rows: BillerServiceRow[] =
            await this.dataSource.query(
                `
        SELECT
          b.id AS biller_id,
          b.code AS biller_code,
          b.name AS biller_name,
          b.active AS biller_active,
          bs.id AS service_id,
          bs.name AS service_name,
          bs.active AS service_active,
          bs.min_amount::text AS min_amount,
          bs.max_amount::text AS max_amount,
          bi.provider_code,
          bi.active AS integration_active
        FROM billers b
        INNER JOIN biller_services bs
          ON bs.biller_id = b.id
        LEFT JOIN biller_integrations bi
          ON bi.biller_id = b.id
        WHERE b.id = $1
          AND bs.id = $2
        `,
                [dto.billerId, dto.serviceId],
            );

        if (rows.length === 0) {
            throw new NotFoundException(
                'Biller or service not found',
            );
        }

        const service = rows[0];

        if (!service.biller_active || !service.service_active) {
            throw new BadRequestException(
                'Biller or service is inactive',
            );
        }

        // 2. Verify that an active integration is configured.
        if (
            !service.provider_code ||
            !service.integration_active
        ) {
            throw new ConflictException(
                'No active integration configured for this biller',
            );
        }

        // 3. Validate the customer's input against configured fields.
        const inputFields: InputFieldRow[] =
            await this.dataSource.query(
                `
        SELECT name, pattern, required
        FROM input_fields
        WHERE service_id = $1
        ORDER BY name ASC
        `,
                [dto.serviceId],
            );

        validateCustomerInput(
            dto.customerInput,
            inputFields,
        );

        // 4. Select the provider adapter.
        const adapter = this.adapterFactory.getAdapter(
            service.provider_code,
        );

        // 5. Request the bill information.
        const billInfo = await adapter.inquire({
            billerId: dto.billerId,
            serviceId: dto.serviceId,
            customerInput: dto.customerInput,
        }).catch((error: unknown) => {
            this.logger.warn(
                `Inquiry at ${service.biller_code} failed: ${String(error)}`,
            );
            throw new BadGatewayException(
                `${service.biller_name} is not available right now. Please try again later.`,
            );
        });

        // 6. Validate the returned amount.
        const billAmountCents = moneyToCents(
            billInfo.amountDue,
        );

        const minimumCents = moneyToCents(
            service.min_amount,
        );

        const maximumCents = moneyToCents(
            service.max_amount,
        );

        if (
            billAmountCents < 500n ||
            billAmountCents > 1000000n ||
            billAmountCents < minimumCents ||
            billAmountCents > maximumCents
        ) {
            throw new BadRequestException(
                'Bill amount is outside the permitted limits',
            );
        }

        const billAmount = centsToMoney(billAmountCents);

        // 7. Calculate the service fee.
        const feeAmount =
            await this.feeCalculator.calculateFee(
                this.dataSource.manager,
                dto.serviceId,
                dto.billerId,
                billAmount,
            );

        // 8. Calculate the final payable amount.
        const totalAmount = centsToMoney(
            billAmountCents + moneyToCents(feeAmount),
        );

        return {
            biller: {
                id: service.biller_id,
                code: service.biller_code,
                name: service.biller_name,
            },
            service: {
                id: service.service_id,
                name: service.service_name,
            },
            billerReference: billInfo.billerReference,
            billAmount,
            feeAmount,
            totalAmount,
        };
    }
}
