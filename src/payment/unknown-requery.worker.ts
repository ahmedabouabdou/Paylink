import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { UnknownRequeryService } from './unknown-requery.service';

@Injectable()
export class UnknownRequeryWorker {
    private readonly logger = new Logger(UnknownRequeryWorker.name);
    private isProcessing = false;

    constructor(private readonly requeryService: UnknownRequeryService) { }

    // Checks every 30 seconds for Unknown payments that are due a re-query.
    @Cron('*/30 * * * * *')
    async run(): Promise<void> {
        if (this.isProcessing) {
            return;
        }

        this.isProcessing = true;

        try {
            await this.requeryService.processDueJobs();
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.error(`Unknown re-query run failed: ${message}`);
        } finally {
            this.isProcessing = false;
        }
    }
}