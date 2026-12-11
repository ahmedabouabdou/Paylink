
import {
    Injectable,
    ConflictException,
    UnauthorizedException,
} from '@nestjs/common';

import { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';

import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class AuthService {
    constructor(
        private readonly dataSource: DataSource,
        private readonly jwtService: JwtService,
    ) { }

    // CUSTOMER REGISTRATION
    async register(dto: RegisterDto) {
        const passwordHash = await bcrypt.hash(dto.password, 12);

        try {
            const account = await this.dataSource.transaction(
                async (manager) => {
                    const rows = await manager.query(
                        `INSERT INTO accounts
             (full_name, phone, email, password_hash, role, verification_level)
             VALUES ($1, $2, $3, $4, 'CUSTOMER', 'BASIC')
             RETURNING id, full_name, phone, email, role,
                       verification_level, status, created_at`,
                        [
                            dto.fullName,
                            dto.phone,
                            dto.email ?? null,
                            passwordHash,
                        ],
                    );

                    const newAccount = rows[0];

                    await manager.query(
                        `INSERT INTO wallets (account_id, currency)
             VALUES ($1, 'EGP')`,
                        [newAccount.id],
                    );

                    return newAccount;
                },
            );

            const accessToken = await this.jwtService.signAsync({
                sub: account.id,
                role: account.role,
            });

            return {
                message: 'Customer registered successfully',
                account,
                wallet: { currency: 'EGP' },
                accessToken,
            };

        } catch (error) {
            if (
                typeof error === 'object' &&
                error !== null &&
                'code' in error &&
                error.code === '23505'
            ) {
                throw new ConflictException(
                    'Phone number or email already exists',
                );
            }

            throw error;
        }
    }

    // CUSTOMER LOGIN
    async login(dto: LoginDto) {
        const rows = await this.dataSource.query(
            `SELECT id, full_name, phone, role, password_hash,
              verification_level, status
       FROM accounts
       WHERE phone = $1
       LIMIT 1`,
            [dto.phone],
        );

        const account = rows[0];

        if (!account) {
            throw new UnauthorizedException('Invalid phone number or password');
        }

        const passwordMatches = await bcrypt.compare(
            dto.password,
            account.password_hash,
        );

        if (!passwordMatches) {
            throw new UnauthorizedException('Invalid phone number or password');
        }

        if (
            account.status === 'BLOCKED' &&
            (!account.blocked_until ||
                new Date(account.blocked_until).getTime() > Date.now())
        ) {
            throw new UnauthorizedException('Account is blocked');
        }

        if (account.status === 'BLOCKED') {
            await this.dataSource.query(
                `UPDATE accounts
         SET status = 'ACTIVE', blocked_until = NULL
         WHERE id = $1`,
                [account.id],
            );
            account.status = 'ACTIVE';
        }

        const accessToken = await this.jwtService.signAsync({
            sub: account.id,
            role: account.role,
        });

        delete account.password_hash;

        return {
            message: 'Login successful',
            account,
            accessToken,
        };
    }
}
