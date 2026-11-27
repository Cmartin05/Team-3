//This will be the Lambda code for orderService//

//Import AWS SDK v3 DynamoDB clients
const {DynamoDBClient} = require("@aws-sdk/client-dynamodb");
const {
    DynamoDBDocumentClient,
    PutCommand,
    GetCommand,
    UpdateCommand,
    ScanCommand,
    DeleteCommand,
} = require("@aws-sdk/lib-dynamodb");

// dynamo table name
const dynamoTableName = "ordersapi";
// dynamo region
const dynamoTableRegion = "us-east-1";

//Create DynamoDB client and document client
const dynamoDBClient = new DynamoDBClient({ region: dynamoTableRegion });
const dynamo = DynamoDBDocumentClient.from(dynamoDBClient);

//define all request methods here
const REQUEST_METHOD = {
    POST: "POST",
    GET: "GET",
    DELETE: "DELETE",
    PATCH: "PATCH",
};

//define all status codes here
const STATUS_CODE = {
    SUCCESS: 200,
    SUCCESS_POST: 201,
    BAD_REQUEST: 400,
    NOT_FOUND: 404,
};

//Valid order statuses (must match YAML exactly)
const VALID_STATUSES = [
    "cancelled",
    "orders received",
    "being prepared",
    "ready for delivery",
    "out for delivery",
    "delivered",
];

//paths
const ordersPath = "/orders";
const ordersParamPath = `${ordersPath}/{orderid}`;
const ordersStatusPath = `${ordersPath}/{orderid}/status`;

/**
 * MAIN HANDLER
 * routes API Gateway requests to proper function
 */
exports.handler = async (event) => {
  console.log("Request event method: ", event.httpMethod);
  console.log("EVENT\n" + JSON.stringify(event, null, 2));

  let response;
  switch (true) {
    //get a list of orders GET
    case event.httpMethod === REQUEST_METHOD.GET &&
      event.requestContext.resourcePath === ordersPath:
      response = await getOrders(event.queryStringParameters || {});
    break;
    //add new order POST
    case event.httpMethod === REQUEST_METHOD.POST &&
      event.requestContext.resourcePath === ordersPath:
      response = await saveOrder(JSON.parse(event.body));
      break;
    //delete all orders DELETE
    case event.httpMethod === REQUEST_METHOD.DELETE &&
      event.requestContext.resourcePath === ordersPath:
      response = await deleteOrders(
        event.body ? JSON.parse(event.body) : {}
      );
      break;
    //get an order by id GET
    case event.httpMethod === REQUEST_METHOD.GET &&
      event.requestContext.resourcePath === ordersParamPath:
      response = await getOrder(Number(event.pathParameters.orderid));
      break;
    //modify an order by id PATCH
    case event.httpMethod === REQUEST_METHOD.PATCH &&
      event.requestContext.resourcePath === ordersParamPath:
      response = await modifyOrder(
        Number(event.pathParameters.orderid),
        JSON.parse(event.body)
      );
      break;
    //get current order status GET 
    case event.httpMethod === REQUEST_METHOD.GET &&
      event.requestContext.resourcePath === ordersStatusPath:
      response = await getOrderStatus(Number(event.pathParameters.orderid));
      break;
    // modify order status PATCH
    case event.httpMethod === REQUEST_METHOD.PATCH &&
      event.requestContext.resourcePath === ordersStatusPath:
      response = await modifyOrderStatus(
        Number(event.pathParameters.orderid),
        JSON.parse(event.body)
      );
      break;

    // invalid requests
    default:
      response = buildResponse(
        STATUS_CODE.NOT_FOUND,
        { message: "Route not found" }
      );
      break;
  }
  return response;
};

function isValidFoodItem(item) {
  return (
    item &&
    typeof item["food name"] === "string" &&
    Number.isInteger(item.qty) &&
    typeof item.size === "string" &&
    Number.isInteger(item.price)
  );
}

function validateCreateOrder(body) {
  if (!body || typeof body !== "object") {
    return "Missing request body";
  }
  if (!Number.isInteger(body.customerid)) {
    return "customerid is required and must be an integer";
  }
  if (typeof body.addressfordelivery !== "string" || body.addressfordelivery.trim() === "") {
    return "addressfordelivery is required";
  }
  if (typeof body.restaurant !== "string") {
    return "restaurant must be a string";
  }
  if (!VALID_STATUSES.includes(body.orderstatus)) {
    return "Invalid orderstatus";
  }
  if (!Array.isArray(body.orderitems) || body.orderitems.length === 0) {
    return "orderitems must be a non-empty array";
  }
  for (const item of body.orderitems) {
    if (!isValidFoodItem(item)) {
      return "One or more food items are invalid";
    }
  }
  return null;
}

function isValidStatusTransition(currentStatus, newStatus) {
  const transitions = {
    "orders received": ["being prepared", "cancelled"],
    "being prepared": ["ready for delivery", "cancelled"],
    "ready for delivery": ["out for delivery", "cancelled"],
    "out for delivery": ["delivered"],
    "delivered": [],
    "cancelled": [],
  };
  return transitions[currentStatus]?.includes(newStatus) || false;
}

async function nextID() {
  const params = {
    TableName: dynamoTableName,
    ProjectionExpression: "orderid",
  };

  try {
    const response = await dynamo.send(new ScanCommand(params));
    const orders = response.Items || [];

    if (orders.length === 0) {
      return 1;
    }

    const lastID = Math.max(...orders.map((order) => Number(order.orderid)));
    return lastID + 1;
  } catch (err) {
    console.error("Error generating next orderid:", err);
    throw err;
  }
}

async function saveOrder(requestBody) {
  const validationError = validateCreateOrder(requestBody);
  if (validationError) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: validationError
    });
  }
  const generatedOrderId = await nextID();

  const orderItem = {
    orderid: generatedOrderId,
    customerid: requestBody.customerid,
    addressfordelivery: requestBody.addressfordelivery,
    delivererid: requestBody.delivererid ?? null,
    orderstatus: requestBody.orderstatus,
    restaurant: requestBody.restaurant,
    "special instructions": requestBody["special instructions"] ?? "",
    orderitems: requestBody.orderitems
  };

  const commandParams = {
    TableName: dynamoTableName,
    Item: orderItem,
  };
  const command = new PutCommand(commandParams);

  try {
    await dynamo.send(command);
    return buildResponse(STATUS_CODE.SUCCESS_POST, {
      orderid: generatedOrderId,
    });
  } catch (err) {
    console.error("Problem adding new order to the database: ", err);
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Could not create order",
    });
  }
}

async function getOrders(queryParams) {
  const params = {
    TableName: dynamoTableName,
  };

  const command = new ScanCommand(params);

  try {
    const response = await dynamo.send(command);
    let items = response.Items || [];

    if (queryParams.customerid !== undefined) {
      const customerID = Number(queryParams.customerid);
      if (!Number.isInteger(customerID)) {
        return buildResponse(STATUS_CODE.BAD_REQUEST, {
          message: "Invalid customerid",
        });
      }
      items = items.filter((item) => item.customerid === customerID);
    }

    if (queryParams.delivererid !== undefined) {
      const delivererID = Number(queryParams.delivererid);
      if (!Number.isInteger(delivererID)) {
        return buildResponse(STATUS_CODE.BAD_REQUEST, {
          message: "Invalid delivererid",
        });
      }
      items = items.filter((item) => item.delivererid === delivererID);
    }
    
    if (queryParams.orderstatus !== undefined) {
      if (!VALID_STATUSES.includes(queryParams.orderstatus)) {
        return buildResponse(STATUS_CODE.BAD_REQUEST, {
          message: "Invalid orderstatus",
        });
      }
      items = items.filter(
        (item) => item.orderstatus === queryParams.orderstatus
      );
    }

    return buildResponse(STATUS_CODE.SUCCESS, items);
  } catch (err) {
    console.error("Error getting list of orders: ", err);
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Could not retrieve orders",
    });
  }
}

async function getOrder(orderID) {
  if (!Number.isInteger(orderID)) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Invalid orderid",
    });
  }

  const params = {
    TableName: dynamoTableName,
    Key: {
      orderid: orderID,
    },
  };

  const command = new GetCommand(params);

  try {
    const response = await dynamo.send(command);

    if (!response.Item) {
      return buildResponse(STATUS_CODE.NOT_FOUND, {
        message: "Order not found",
      });
    }

    return buildResponse(STATUS_CODE.SUCCESS, response.Item);
  } catch (err) {
    console.error(`Problem getting order with id ${orderID}:`, err);
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Could not retrieve order",
    });
  }
}

async function modifyOrder(orderID, requestBody) {
  if (!Number.isInteger(orderID)) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Invalid orderid",
    });
  }

  if (
    !requestBody ||
    typeof requestBody.updatefield !== "string" ||
    requestBody.updatevalue === undefined
  ) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Request must include updatefield and updatevalue",
    });
  }

  const allowedFields = ["delivererid", "special instructions", "restaurant"];
  if (!allowedFields.includes(requestBody.updatefield)) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Invalid updatefield",
    });
  }

  if (
    requestBody.updatefield === "restaurant" &&
    typeof requestBody.updatevalue !== "string"
  ) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "restaurant must be a string",
    });
  }

  if (
    requestBody.updatefield === "special instructions" &&
    typeof requestBody.updatevalue !== "string"
  ) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "special instructions must be a string",
    });
  }

  const existingOrderResponse = await dynamo.send(
    new GetCommand({
      TableName: dynamoTableName,
      Key: {
        orderid: orderID,
      },
    })
  );

  if (!existingOrderResponse.Item) {
    return buildResponse(STATUS_CODE.NOT_FOUND, {
      message: "Order not found",
    });
  }

  if (
    requestBody.updatefield === "delivererid" &&
    !Number.isInteger(requestBody.updatevalue)
  ) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "delivererid must be an integer",
    });
  }

  if (requestBody.updatefield === "delivererid") {
    if (existingOrderResponse.Item.orderstatus !== "ready for delivery") {
      return buildResponse(STATUS_CODE.BAD_REQUEST, {
        message: "Order must be ready for delivery to assign deliverer",
      });
    }

    if (
      existingOrderResponse.Item.delivererid !== null &&
      existingOrderResponse.Item.delivererid !== undefined
    ) {
      return buildResponse(STATUS_CODE.BAD_REQUEST, {
        message: "Order is already assigned",
      });
    }
  }

  const attributeName = "#uf";
  const params = {
    TableName: dynamoTableName,
    Key: {
      orderid: orderID,
    },
    UpdateExpression: `set ${attributeName} = :value`,
    ExpressionAttributeNames: {
      "#uf": requestBody.updatefield,
    },
    ExpressionAttributeValues: {
      ":value": requestBody.updatevalue,
    },
    ReturnValues: "ALL_NEW",
  };

  const command = new UpdateCommand(params);

  try {
    const dbresponse = await dynamo.send(command);

    const responseBody = {
      Operation: "UPDATE",
      Message: "SUCCESS",
      UpdatedAttributes: dbresponse.Attributes,
    };

    return buildResponse(STATUS_CODE.SUCCESS, responseBody);
  } catch (err) {
    console.error(`Error updating order with id ${orderID}:`, err);
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Could not update order",
    });
  }
}

async function getOrderStatus(orderID) {
  if (!Number.isInteger(orderID)) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Invalid orderid",
    });
  }

  const params = {
    TableName: dynamoTableName,
    Key: {
      orderid: orderID,
    },
  };

  const command = new GetCommand(params);

  try {
    const response = await dynamo.send(command);

    if (!response.Item) {
      return buildResponse(STATUS_CODE.NOT_FOUND, {
        message: "Order not found",
      });
    }

    return buildResponse(STATUS_CODE.SUCCESS, {
      "new status value": response.Item.orderstatus,
    });
  } catch (err) {
    console.error(`Problem getting order status for id ${orderID}:`, err);
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Could not retrieve order status",
    });
  }
}

async function modifyOrderStatus(orderID, requestBody) {
  if (!Number.isInteger(orderID)) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Invalid orderid",
    });
  }

  const newStatus = requestBody["new status value"];

  if (!VALID_STATUSES.includes(newStatus)) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Invalid new status value",
    });
  }

  const existingOrderResponse = await dynamo.send(
    new GetCommand({
      TableName: dynamoTableName,
      Key: {
        orderid: orderID,
      },
    })
  );

  if (!existingOrderResponse.Item) {
    return buildResponse(STATUS_CODE.NOT_FOUND, {
      message: "Order not found",
    });
  }

  if (
    !isValidStatusTransition(existingOrderResponse.Item.orderstatus, newStatus)
  ) {
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: `Invalid status transition from ${existingOrderResponse.Item.orderstatus} to ${newStatus}`,
    });
  }

  const params = {
    TableName: dynamoTableName,
    Key: {
      orderid: orderID,
    },
    UpdateExpression: "set orderstatus = :value",
    ExpressionAttributeValues: {
      ":value": newStatus,
    },
    ReturnValues: "ALL_NEW",
  };

  const command = new UpdateCommand(params);

  try {
    const dbresponse = await dynamo.send(command);

    const responseBody = {
      Operation: "UPDATE STATUS",
      Message: "SUCCESS",
      UpdatedAttributes: dbresponse.Attributes,
    };

    return buildResponse(STATUS_CODE.SUCCESS, responseBody);
  } catch (err) {
    console.error(`Error updating order status for id ${orderID}:`, err);
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Could not update order status",
    });
  }
}

async function deleteOrders(requestBody) {
    //check for admin user status
    if (!requestBody || requestBody.admin !== true) {
        return buildResponse(STATUS_CODE.BAD_REQUEST, {
            message: "Must be admin to delete orders",
        });
    }
    const scanParams = {
    TableName: dynamoTableName,
  };

  try {
    const data = await dynamo.send(new ScanCommand(scanParams));
    let deletedCount = 0;

    for (const item of data.Items || []) {
      const deleteParams = {
        TableName: dynamoTableName,
        Key: {
          orderid: item.orderid,
        },
      };

      await dynamo.send(new DeleteCommand(deleteParams));
      deletedCount++;
    }

    const responseBody = {
      Operation: "DELETE ALL",
      Message: "SUCCESS",
      DeletedCount: deletedCount,
    };

    return buildResponse(STATUS_CODE.SUCCESS, responseBody);
  } catch (err) {
    console.error("Error deleting all orders:", err);
    return buildResponse(STATUS_CODE.BAD_REQUEST, {
      message: "Could not delete orders",
    });
  }
}

function buildResponse(statusCode, body) {
  return {
    statusCode: statusCode,
    headers: { 
        "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  };
}
