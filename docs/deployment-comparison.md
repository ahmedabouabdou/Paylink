# Deployment comparison

Prices are AWS on-demand list prices for US East, looked up on 18 December 2026, for 730 hours per month, without traffic,
storage, backup or tax. Check them again before a real decision.

| | Local: compose on a laptop | Virtual machine: compose on one EC2 `t3.large` | Managed containers: ECS Fargate |
|---|---|---|---|
| What runs | The whole stack | The same compose file | API and worker on Fargate, RDS PostgreSQL, Amazon MQ, load balancer |
| **Cost per month** | 0, on hardware we have | About $61 (2 vCPU, 8 GB) | About $230, see below |
| **Scaling** | Cores of the laptop. Measured: 100 payments/s with 4 API processes | Larger machine, with downtime | More API tasks, automatically. The database is still one. |
| **Risk: failure** | Laptop off means system off | One machine and one disk | Tasks restart on other hosts. A single-zone database is still a risk. |
| **Risk: data** | No backup | We must build backups | Automatic backups in RDS |
| **Risk: security** | Not reachable from outside | We patch the OS, the firewall and the secrets | AWS patches hosts. More permissions to configure. |
| **Risk: operation** | One script, rollback tested | The same script through SSH | New tools: task definitions, IAM, networks |
| Public callback URL | No | Yes | Yes |

| Fargate option | Calculation | Per month |
|---|---|---|
| API 2 vCPU, 4 GB and worker 0.25 vCPU, 0.5 GB | 2.25 x $0.04048 x 730 + 4.5 x $0.004445 x 730 | $81 |
| PostgreSQL `db.t4g.medium`, one zone | $0.065 x 730 | $47 |
| RabbitMQ `mq.m7g.medium`, one broker | $0.117 x 730 (price from a third party) | $85 |
| Application Load Balancer | $0.0225 x 730, without capacity units | $16 |
| **Total** | | **about $230** |

## Recommendation

- **For this course: local.** It costs nothing, the pipeline can deploy to it, and it met the performance target.
- **For a pilot with real customers: the virtual machine.** Same compose file, same script, and a public address for TopUpNet.
  It needs backups first, and a load test, because it has far fewer cores than the laptop.
- **For production: managed containers.** Real money justifies managed backups and automatic restart. The images, health
  checks and environment variables that we have are what Fargate needs.

Sources: [EC2 T3](https://aws.amazon.com/ec2/instance-types/t3/), [Fargate](https://aws.amazon.com/fargate/pricing/),
[Fargate rates](https://www.usage.ai/?p=12788), [db.t4g.medium](https://sparecores.com/database/aws/db.t4g.medium),
[Amazon MQ](https://cloudburn.io/blog/amazon-mq-pricing), [Elastic Load Balancing](https://aws.amazon.com/elasticloadbalancing/pricing/).
