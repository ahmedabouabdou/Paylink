import { BadRequestException, ConflictException } from '@nestjs/common';

export type InputFieldRow = {
    name: string;
    pattern: string | null;
    required: boolean;
};

/** Checks the customer's input against the fields configured for a service. */
export function validateCustomerInput(
    customerInput: Record<string, string>,
    fields: InputFieldRow[],
): void {
    if (
        !customerInput ||
        typeof customerInput !== 'object' ||
        Array.isArray(customerInput)
    ) {
        throw new BadRequestException(
            'Customer input must be an object',
        );
    }

    for (const [key, value] of Object.entries(customerInput)) {
        if (typeof value !== 'string') {
            throw new BadRequestException(
                `Input field "${key}" must be a string`,
            );
        }
    }

    const allowedFields = new Set(
        fields.map((field) => field.name),
    );

    for (const key of Object.keys(customerInput)) {
        if (!allowedFields.has(key)) {
            throw new BadRequestException(
                `Unexpected customer input field: ${key}`,
            );
        }
    }

    for (const field of fields) {
        const value = customerInput[field.name];

        if (
            field.required &&
            (!value || !value.trim())
        ) {
            throw new BadRequestException(
                `Field "${field.name}" is required`,
            );
        }

        if (value && field.pattern) {
            let pattern: RegExp;

            try {
                pattern = new RegExp(field.pattern);
            } catch {
                throw new ConflictException(
                    `Invalid validation pattern configured for "${field.name}"`,
                );
            }

            if (!pattern.test(value)) {
                throw new BadRequestException(
                    `Invalid value for field "${field.name}"`,
                );
            }
        }
    }
}
