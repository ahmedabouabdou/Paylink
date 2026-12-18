import { join } from 'node:path';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

/** Shared by main.ts and the integration tests. */
export function configureApp(app: INestApplication): OpenAPIObject {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // The web page: plain files that use the same public API as every client.
  (app as NestExpressApplication).useStaticAssets(
    join(process.cwd(), 'public'),
    {
      setHeaders: (response) => {
        response.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
        );
      },
    },
  );

  const config = new DocumentBuilder()
    .setTitle('PayLink API')
    .setDescription('PayLink backend API documentation')
    .setVersion('1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', in: 'header' },
      'JWT-auth',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  return document;
}
