# PRTS - Remote Terminal Management System

A remote terminal management client system implemented using PyQt5 and WebSocket, designed to connect to a server and perform remote management operations.

## Features

- **User Authentication**: Authenticate via WebSocket connection with password remember functionality
- **System Tools**: Clean temporary files, clear DNS cache
- **Remote Control**: Schedule shutdown, cancel scheduled shutdown, immediate shutdown
- **Client Binding**: View client ID and manage binding/unbinding

## Technology Stack

- Python 3.9+
- PyQt5 5.15.10
- WebSocket (websocket-client)

## Project Structure

```
├── launcher.py          # Launcher entry point
├── main.py              # Main program module
├── login_window.py      # Login window
├── main_window.py       # Main window
├── prts.png             # Application icon
└── prtscl.ico           # Windows icon
```

## Quick Start

### System Requirements

- Python 3.9 or higher
- Windows operating system

### Install Dependencies

```bash
pip install PyQt5 websocket-client
```

### Run the Program

```bash
python launcher.py
```

Or run directly:

```bash
python main.py
```

## Usage Instructions

1. **Login**: Enter username and password to connect to the server at `ws://8.153.36.132:8765`
2. **Remember Password**: Check the "Remember Password" option to save login credentials
3. **Main Interface**: After successful login, access the main control panel to perform various remote management tasks

### Core Functions

| Function | Description |
|----------|-------------|
| Clean Temporary Files | Remove files in the system temporary directory |
| Clear DNS | Refresh the DNS cache |
| Schedule Shutdown | Set a delayed shutdown time |
| Cancel Shutdown | Cancel an already scheduled shutdown |
| Immediate Shutdown | Shut down the computer immediately |
| Show UID | View the current client identifier |

## License

This project is intended solely for learning and research purposes.