# Tiger Chow

A serverless backend for a food ordering and delivery platform, developed as a collaborative software engineering project for CPSC 3720 at Clemson University during Spring 2026.

## Overview

Tiger Chow provides RESTful API services for managing customer and employee accounts, processing food orders, and tracking delivery statuses. The backend uses AWS Lambda and Amazon DynamoDB to handle application logic and persistent data storage.

The project demonstrates cloud computing, API design, database integration, backend development, and collaborative software engineering.

## Features

### Account Management

- Create customer and employee accounts.
- Retrieve, update, and delete individual accounts.
- Filter accounts by user type.
- Support customer, business, customer service, administrator, restaurant employee, restaurant manager, and driver account types.
- Validate required account fields.

### Order Management

- Create, retrieve, update, and delete orders through the Orders API.
- Filter orders by customer, delivery driver, or order status.
- Manage food items, quantities, delivery addresses, and special instructions.
- Validate order data and enforce permitted order status transitions.

### Delivery Tracking

The Orders API supports the following order lifecycle:

```mermaid
flowchart TD
    A[Orders Received] --> B[Being Prepared]
    B --> C[Ready for Delivery]
    C --> D[Out for Delivery]
    D --> E[Delivered]
    A --> F[Cancelled]
    B --> F
    C --> F
```

### Notifications API (Designed)

An OpenAPI specification defines notification types and records for password updates and order status changes. The notification Lambda implementation is not included in this repository.

## Technology Stack

| Technology | Purpose |
| --- | --- |
| JavaScript | Backend application logic |
| Node.js | Server-side runtime |
| AWS Lambda | Serverless request processing |
| Amazon API Gateway | REST API routing and integration |
| Amazon DynamoDB | NoSQL data storage |
| AWS SDK for JavaScript v3 | Communication with AWS services |
| OpenAPI 3.0 | API contracts and documentation |
| YAML and JSON | API specifications and example payloads |
| Git and GitHub | Version control and team collaboration |

## System Architecture

The implemented services follow a serverless REST API architecture:

```mermaid
flowchart TD
    A[API Client] --> B[Amazon API Gateway]
    B --> C[Accounts Lambda]
    B --> D[Orders Lambda]
    C --> E[(DynamoDB: accountsapi)]
    D --> F[(DynamoDB: ordersapi)]
```

API requests are routed to the corresponding Lambda handler. Each handler processes requests, interacts with DynamoDB through the AWS SDK, and returns an HTTP response containing JSON data.

## API Endpoints

### Accounts API

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/accounts` | Retrieve accounts with optional filtering |
| POST | `/accounts` | Create an account |
| DELETE | `/accounts` | Delete all accounts (testing operation) |
| GET | `/accounts/{accountid}` | Retrieve an account by ID |
| PATCH | `/accounts/{accountid}` | Update account information |
| DELETE | `/accounts/{accountid}` | Delete an individual account |

### Orders API

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/orders` | Retrieve orders with optional filtering |
| POST | `/orders` | Create an order |
| DELETE | `/orders` | Delete orders through the collection endpoint |
| GET | `/orders/{orderid}` | Retrieve an order by ID |
| PATCH | `/orders/{orderid}` | Update order information |
| GET | `/orders/{orderid}/status` | Retrieve the current order status |
| PATCH | `/orders/{orderid}/status` | Update the order status |

### API Documentation

- [Accounts API specification](specs/accountsService.yaml)
- [Orders API specification](specs/orderService.yaml)
- [Notifications API specification](specs/notifsService.yaml) (design only)

## Repository Structure

```text
Tiger-Chow/
├── Lambda/
│   ├── accounts.mjs
│   └── orders.js
├── specs/
│   ├── accountsService.yaml
│   ├── orderService.yaml
│   ├── notifsService.yaml
│   ├── json_in_out_examples/
│   └── Order_Json_Examples/
├── DynamoDB Table Setup
└── README.md
```

## Example API Request

Create a new food order using `POST /orders` with a JSON request body:

```json
{
  "customerid": 501,
  "addressfordelivery": "123 Main St",
  "restaurant": "Chick-fil-A",
  "orderstatus": "orders received",
  "special instructions": "No pickles",
  "orderitems": [
    {
      "food name": "Chicken Sandwich",
      "qty": 1,
      "size": "Regular",
      "price": 6
    }
  ]
}
```

Additional example payloads are available in the [order examples](specs/Order_Json_Examples/) and [account examples](specs/json_in_out_examples/) directories.

## Getting Started

### Prerequisites

- An AWS account with access to Lambda, API Gateway, DynamoDB, and IAM.
- Node.js and npm.
- Git.

### Deployment Overview

This repository contains Lambda source files and API specifications rather than an automated deployment package. The following steps outline the intended manual setup:

1. Clone the repository.
2. Create DynamoDB tables in `us-east-1` using the table names and numeric partition keys expected by the Lambda code:

   | Table | Partition key | Type |
   | --- | --- | --- |
   | `accountsapi` | `accountid` | Number |
   | `ordersapi` | `orderid` | Number |

3. Make the AWS SDK dependencies available to each Lambda runtime. If bundling them yourself, install:

   ```bash
   npm install @aws-sdk/client-dynamodb @aws-sdk/lib-dynamodb
   ```

4. Configure separate Node.js Lambda functions using `accounts.mjs` and `orders.js`, with handlers `accounts.handler` and `orders.handler`, respectively, assuming the files are at the root of their deployment packages.
5. Configure least-privilege IAM execution roles with the DynamoDB permissions required by each service.
6. Create REST API Gateway resources and methods corresponding to the API specifications, using Lambda proxy integration. Replace placeholder server URLs as needed.
7. Test requests against a development deployment using synthetic data.

**Configuration note:** The original DynamoDB setup document lists `ordersapid`, while the Orders Lambda uses `ordersapi`. Use the name expected by the code or update the configuration consistently.

## Project Status and Future Improvements

Tiger Chow is an academic backend prototype. The repository contains account and order Lambda implementations, API specifications, and example JSON payloads. A live deployment, automated tests, and a frontend are not included or verified here.

Potential improvements include:

- Implement the notifications Lambda service.
- Add authentication and role-based authorization.
- Secure password storage and remove sensitive information from logs and responses.
- Replace scan-based ID generation with a concurrency-safe approach.
- Add automated unit and integration tests.
- Configure infrastructure as code and a CI/CD pipeline.
- Develop a user-facing application.

The bulk-delete endpoints are intended for testing and should not be exposed without appropriate access controls. Do not deploy this prototype with real customer information before addressing its security limitations.

## Contributors

Developed by Team 3 as part of CPSC 3720 — Introduction to Software Engineering, Clemson University, Spring 2026.

This repository represents a collaborative academic project and credits the original development team.
