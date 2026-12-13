import { DataSource } from 'typeorm';

import { BillInquiryService } from './bill-inquiry.service';
import { BillInquiryDto } from './dto/bill-inquiry.dto';
import { BadRequestException } from '@nestjs/common';
import { BillerAdapterFactory } from '../integration/services/biller-adapter.factory';
import { FeeCalculatorService } from './fee-calculator.service';
import { NotFoundException } from '@nestjs/common';
import { ConflictException } from '@nestjs/common';

describe('BillInquiryService', () => {
    let service: BillInquiryService;

    const queryMock = jest.fn();
    const inquireMock = jest.fn();
    const getAdapterMock = jest.fn();
    const calculateFeeMock = jest.fn();

    const dataSourceMock = {
        query: queryMock,
        manager: {},
    } as unknown as DataSource;

    const adapterMock = {
        inquire: inquireMock,
    };

    const adapterFactoryMock = {
        getAdapter: getAdapterMock,
    };

    const feeCalculatorMock = {
        calculateFee: calculateFeeMock,
    };

    const dto: BillInquiryDto = {
        billerId: '550e8400-e29b-41d4-a716-446655440000',
        serviceId: '550e8400-e29b-41d4-a716-446655440001',
        customerInput: {
            meterNumber: '123456789',
        },
    };

    beforeEach(() => {
        jest.clearAllMocks();

        queryMock
            .mockResolvedValueOnce([
                {
                    biller_id: dto.billerId,
                    biller_code: 'ELECTROCO',
                    biller_name: 'ElectroCo',
                    biller_active: true,
                    service_id: dto.serviceId,
                    service_name: 'Electricity',
                    service_active: true,
                    min_amount: '5.00',
                    max_amount: '500.00',
                    provider_code: 'ELECTROCO',
                    integration_active: true,
                },
            ])
            .mockResolvedValueOnce([
                {
                    name: 'meterNumber',
                    pattern: '^\\d{9}$',
                    required: true,
                },
            ]);

        getAdapterMock.mockReturnValue(adapterMock);

        inquireMock.mockResolvedValue({
            amountDue: '125.50',
            billerReference: 'ECO-123456',
        });

        calculateFeeMock.mockResolvedValue('2.50');

        service = new BillInquiryService(
            dataSourceMock,
            adapterFactoryMock as unknown as BillerAdapterFactory,
            feeCalculatorMock as unknown as FeeCalculatorService,
        );
    });

    it('should reject inquiry when biller integration is inactive', async () => {
        queryMock.mockReset();

        queryMock.mockResolvedValueOnce([
            {
                biller_id: dto.billerId,
                biller_code: 'ELECTROCO',
                biller_name: 'ElectroCo',
                biller_active: true,
                service_id: dto.serviceId,
                service_name: 'Electricity',
                service_active: true,
                min_amount: '5.00',
                max_amount: '500.00',
                provider_code: 'ELECTROCO',
                integration_active: false,
            },
        ]);

        await expect(
            service.inquire(dto),
        ).rejects.toThrow(ConflictException);

        expect(getAdapterMock).not.toHaveBeenCalled();
        expect(inquireMock).not.toHaveBeenCalled();
        expect(calculateFeeMock).not.toHaveBeenCalled();
    });
    it('should reject an invalid bill amount returned by the provider', async () => {
        inquireMock.mockResolvedValueOnce({
            amountDue: 'INVALID_AMOUNT',
            billerReference: 'ECO-123456',
        });

        await expect(
            service.inquire(dto),
        ).rejects.toThrow(BadRequestException);

        expect(inquireMock).toHaveBeenCalled();

        expect(calculateFeeMock).not.toHaveBeenCalled();
    });

    it('should reject a bill amount above the service maximum', async () => {
        inquireMock.mockResolvedValueOnce({
            amountDue: '500.01',
            billerReference: 'ECO-123456',
        });

        await expect(
            service.inquire(dto),
        ).rejects.toThrow(BadRequestException);

        expect(inquireMock).toHaveBeenCalled();

        expect(calculateFeeMock).not.toHaveBeenCalled();
    });
    it('should reject a bill amount below the service minimum', async () => {
        inquireMock.mockResolvedValueOnce({
            amountDue: '4.99',
            billerReference: 'ECO-123456',
        });

        await expect(
            service.inquire(dto),
        ).rejects.toThrow(BadRequestException);

        expect(inquireMock).toHaveBeenCalled();

        expect(calculateFeeMock).not.toHaveBeenCalled();
    });
    it('should reject inquiry when biller or service does not exist', async () => {
        // Remove the default database mock response.
        queryMock.mockReset();

        // Simulate no matching biller/service.
        queryMock.mockResolvedValueOnce([]);

        await expect(
            service.inquire(dto),
        ).rejects.toThrow(NotFoundException);

        // The provider must not be contacted.
        expect(getAdapterMock).not.toHaveBeenCalled();

        expect(inquireMock).not.toHaveBeenCalled();

        expect(calculateFeeMock).not.toHaveBeenCalled();
    });
    it('should reject invalid customer input before contacting the biller', async () => {
        const invalidDto: BillInquiryDto = {
            ...dto,
            customerInput: {
                meterNumber: 'ABC123',
            },
        };

        await expect(
            service.inquire(invalidDto),
        ).rejects.toThrow(BadRequestException);

        expect(getAdapterMock).not.toHaveBeenCalled();

        expect(inquireMock).not.toHaveBeenCalled();

        expect(calculateFeeMock).not.toHaveBeenCalled();
    });
    it('should successfully inquire about a bill and calculate the total amount', async () => {
        const result = await service.inquire(dto);

        expect(result).toEqual({
            biller: {
                id: dto.billerId,
                code: 'ELECTROCO',
                name: 'ElectroCo',
            },
            service: {
                id: dto.serviceId,
                name: 'Electricity',
            },
            billerReference: 'ECO-123456',
            billAmount: '125.50',
            feeAmount: '2.50',
            totalAmount: '128.00',
        });

        expect(getAdapterMock).toHaveBeenCalledWith('ELECTROCO');

        expect(inquireMock).toHaveBeenCalledWith({
            billerId: dto.billerId,
            serviceId: dto.serviceId,
            customerInput: dto.customerInput,
        });

        expect(calculateFeeMock).toHaveBeenCalledWith(
            dataSourceMock.manager,
            dto.serviceId,
            dto.billerId,
            '125.50',
        );
    });
});