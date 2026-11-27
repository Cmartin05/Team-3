//Import AWS SDK v3 DynamoDB clients
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
    DynamoDBDocumentClient,
    PutCommand,
    GetCommand,
    UpdateCommand,
    ScanCommand,
    DeleteCommand,
} from "@aws-sdk/lib-dynamodb";

// dynamo table name
const dynamoTableName = "accountsapi";
// dyname region
const dynamoTableRegion = "us-east-1";

const dynamoDBClient = new DynamoDBClient({ region: dynamoTableRegion });
const dynamo = DynamoDBDocumentClient.from(dynamoDBClient);

// define all request methods here
const REQUEST_METHOD = {
    POST: "POST",
    GET: "GET",
    DELETE: "DELETE",
    PATCH: "PATCH",
};

// define all status codes here
const STATUS_CODE = {
    SUCCESS: 200,
    SUCCESS_POST: 201,
    BAD_REQUEST: 400,
    NOT_FOUND: 404,
};

// paths
const accountsPath = "/accounts";
const accountsParamPath = `${accountsPath}/{accountid}`;

async function nextID() {
  const params = {
    TableName: dynamoTableName,
    ProjectionExpression: "accountid",
  };

  try {
    const response = await dynamo.send(new ScanCommand(params));
    const orders = response.Items || [];

    if (orders.length === 0) {
      return 1;
    }

    const lastID = Math.max(...orders.map((account) => Number(account.accountid)));
    return lastID + 1;
  } catch (err) {
    console.error("Error generating next orderid:", err);
    throw err;
  }
}


export const handler = async (event) => {
    try {
        console.log("Request event method: ", event.httpMethod);
        console.log("EVENT\n" + JSON.stringify(event));

        let response;

        switch (true) {
            // get a list of accounts GET /accounts
            case event.httpMethod === REQUEST_METHOD.GET &&
                event.resource === accountsPath:
                response = await getAccounts(event);
                break;

            // add new account POST /accounts
            case event.httpMethod === REQUEST_METHOD.POST &&
                event.resource === accountsPath:
                response = await postAccount(event);
                break;

            // delete all accounts DELETE /accounts
            case event.httpMethod === REQUEST_METHOD.DELETE &&
                event.resource === accountsPath:
                response = await deleteAllAccounts();
                break;

            // get an account by id GET /accounts/{accountid}
            case event.httpMethod === REQUEST_METHOD.GET &&
                event.resource === accountsParamPath:
                response = await getAccountByID(event)
                break;

            // modify account by id PATCH /accounts/{accountid}
            case event.httpMethod === REQUEST_METHOD.PATCH &&
                event.resource === accountsParamPath:
                response = await updateAccountbyID(event)
                break;

            // delete account by id DELETE /accounts/{accountid}
            case event.httpMethod === REQUEST_METHOD.DELETE &&
                event.resource === accountsParamPath:
                response = await deleteAccountByID(event)
                break;

            // invalid requests
            default:
                response = buildResponse(
                    STATUS_CODE.NOT_FOUND,
                    { message: "Path not found" }
                );
                break;
        }
        return response;
    } catch (error) {
        console.error("Handler error:", error);

        return buildResponse(500, {
            message: "Internal server error",
            error: error.message,
        });
    }
};


// function for getting list of accounts
async function getAccounts(event) {
    // need || {} just in case there are no query parameters and you are just doing /accounts
    const paramsInput = event.queryStringParameters || {};
    const usertype = paramsInput.usertype;
    const sortField = paramsInput.sort;

    const validUserTypes = [
        "customer",
        "business",
        "CSR",
        "admin",
        "rest_emp",
        "rest_mgr",
        "driver"
    ];

    if (usertype && !validUserTypes.includes(usertype)) {
        return buildResponse(STATUS_CODE.BAD_REQUEST, {
            message: "Invalid usertype",
        });
    }

    let params = {
        TableName: dynamoTableName,
    };

    if (usertype) {
        // :u is a placeholder variable for the actual usertype
        params.FilterExpression = "usertype = :u";
        params.ExpressionAttributeValues = { ":u": usertype, };
    }

    const data = await dynamo.send(new ScanCommand(params));
    let items = data.Items || [];

    if (sortField === "lastlogin") {
        items.sort((a, b) => {
            return new Date(a.lastlogin) - new Date(b.lastlogin);
        })
    }

    return buildResponse(STATUS_CODE.SUCCESS, data.Items);
}


// function for adding new user
async function postAccount(event) {
    const body = JSON.parse(event.body);

    // trim also make sure the field is not blank
    if (!body.username?.trim() || !body.password?.trim() || !body.email?.trim()) {
        return buildResponse(STATUS_CODE.BAD_REQUEST, { message: "Missing field(s)", });
    }

    const validUserTypes = [
        "customer",
        "business",
        "CSR",
        "admin",
        "rest_emp",
        "rest_mgr",
        "driver"
    ];

    if (!validUserTypes.includes(body.usertype)) {
        return buildResponse(STATUS_CODE.BAD_REQUEST, {
            message: "Invalid usertype",
        });
    }

  const generatedOrderId = await nextID();

    const newItem = {
        accountid: generatedOrderId,
        ...body,
    };

    await dynamo.send(
        new PutCommand({
            TableName: dynamoTableName,
            Item: newItem,
        })
    );

    return buildResponse(STATUS_CODE.SUCCESS_POST, { accountid: newItem.accountid, });
}

// function for deleting all accounts
async function deleteAllAccounts() {
    const data = await dynamo.send(
        new ScanCommand({ TableName: dynamoTableName })
    );

    for (const item of data.Items) {
        await dynamo.send(
            new DeleteCommand({
                TableName: dynamoTableName,
                Key: {
                    accountid: item.accountid,
                },
            })
        );
    }

    return buildResponse(STATUS_CODE.SUCCESS, {
        message: "All accounts deleted",
    });
}


// function for getting account by id
async function getAccountByID(event) {
    const accountid = Number(event.pathParameters.accountid);

    const data = await dynamo.send(
        new GetCommand({
            TableName: dynamoTableName,
            Key: { accountid },
        })
    );

    //input validation
    if (!data.Item) {
        return buildResponse(STATUS_CODE.NOT_FOUND, {
            message: "Invalid ID",
        });
    }

    return buildResponse(STATUS_CODE.SUCCESS, data.Item);
}

// function for modifying an account by id
async function updateAccountbyID(event) {
    const accountid = Number(event.pathParameters.accountid);
    const body = JSON.parse(event.body);

    if (!body.updatefield || body.updatevalue === undefined) {
        return buildResponse(STATUS_CODE.BAD_REQUEST, {
            message: "Missing updatefield or updatevalue"
        });
    }

    const allowedFields = [
        "username",
        "email",
        "phone_number",
        "usertype",
        "lastlogin",
        "password",
        "preference.notification",
        "preference.payment_type",
        "preference.promotions"
    ];

    // rules within preferences
    const valueRules = {
        "preference.notification": ["SMS", "email"],
        "preference.payment_type": ["card", "paypal", "cash"],
        "preference.promotions": [true, false],
    };

    // use to update items within preference
    const fieldMap = {
        payment_type: "preference.payment_type",
        notification: "preference.notification",
        promotions: "preference.promotions",
    };

    const mappedField = fieldMap[body.updatefield] || body.updatefield;

    if (!allowedFields.includes(mappedField)) {
        return buildResponse(STATUS_CODE.BAD_REQUEST, {
            message: "Invalid update field"
        });
    }

    if (valueRules[mappedField]) {
        const allowedValues = valueRules[mappedField];

        if (!allowedValues.includes(body.updatevalue)) {
            return buildResponse(STATUS_CODE.BAD_REQUEST, {
                message: "Invalid value for updatevalue",
            });
        }
    }

    const result = await dynamo.send(
        new UpdateCommand({
            TableName: dynamoTableName,
            Key: { accountid },
            UpdateExpression: `SET ${mappedField} = :value`,
            ExpressionAttributeValues: { ":value": body.updatevalue, },
            ReturnValues: "ALL_NEW",
        })
    );

    return buildResponse(STATUS_CODE.SUCCESS, result.Attributes);
}

// function for deleting an account by id
async function deleteAccountByID(event) {
    const accountid = Number(event.pathParameters.accountid);

    const result = await dynamo.send(
        new DeleteCommand({
            TableName: dynamoTableName,
            Key: { accountid },
            ReturnValues: "ALL_OLD",
        })
    );

    if (!result.Attributes) {
        return buildResponse(STATUS_CODE.NOT_FOUND, {
            message: "Account not found",
        });
    }

    return buildResponse(STATUS_CODE.SUCCESS, {
        message: "Account deleted",
    });
}

// utility function to build the response
function buildResponse(statusCode, body) {
    return {
        statusCode: statusCode,
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
    };
}
