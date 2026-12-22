import os
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    deepseek_model: str = "deepseek-v4-pro"
    # DeepSeek 专有 thinking 参数：auto（仅官方端点 v4 系列）/ on / off
    thinking_mode: str = "auto"
    data_dir: str = os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        "data"
    )
    db_path: str = ""
    md_storage_dir: str = ""

    model_config = {"env_prefix": "DIARY_", "env_file": ".env"}

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        if not self.db_path:
            os.makedirs(self.data_dir, exist_ok=True)
            self.db_path = os.path.join(self.data_dir, "diary.db")
        if not self.md_storage_dir:
            # 默认存储在项目根目录下的 diaries/，方便同步软件直接挂载
            self.md_storage_dir = os.path.join(
                os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                "diaries"
            )
            os.makedirs(self.md_storage_dir, exist_ok=True)

    @property
    def db_path_for_vec(self) -> str:
        """返回 db_path，供向量服务使用"""
        return self.db_path


settings = Settings()
