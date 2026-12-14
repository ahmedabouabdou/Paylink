
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ReconciliationService } from './reconciliation.service';

@Injectable()
export class ReconciliationWorker {
  private readonly logger = new Logger(ReconciliationWorker.name);
  private isProcessing = false;

  constructor(
    private readonly reconciliationService: ReconciliationService,
  ) {}

  // Runs every night at midnight in Egypt.
  @Cron('0 0 * * *', {
    timeZone: 'Africa/Cairo',
  })
  async runNightlyReconciliation(): Promise<void> {
    if (this.isProcessing) {
      this.logger.warn(
        'Nightly reconciliation is already running. Skipping this execution.',
      );
      return;
    }

    this.isProcessing = true;

    try {
      this.logger.log('Starting nightly reconciliation...');

      const result =
        await this.reconciliationService.processReceivedSettlements();

      this.logger.log(
        `Nightly reconciliation completed. Files processed: ${result.processedFiles}`,
      );
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : String(error);

      this.logger.error(
        `Nightly reconciliation failed: ${message}`,
      );
    } finally {
      this.isProcessing = false;
    }
  }
}
